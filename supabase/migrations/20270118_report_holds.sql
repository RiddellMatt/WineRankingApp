-- Issue #1138: reports are kept for 90 days after an account is deleted. When
-- either account of a report is deleted, the report and the content it is about
-- are held in a private place, and deleted 90 days after the first deletion.
-- What is held, who may open it and how to end it: docs/REPORTS.md.
--
-- Needs Matt's OK in chat before it is applied. It needs 20270113_evidence_store.sql
-- and 20270117_guest_photos_kept_for_reports.sql, and no other migration still
-- waiting. Apply it, run the check below, then merge and deploy delete-account and
-- clean-scan-uploads. Every app build and function works with or without it. It can
-- be run twice.
--
-- Warning: 20270112, 20270114 and 20270117 have earlier versions of
-- guest_photo_cleanup, and 20270114 of leftover_guests. Running one of those again
-- after this one brings that version back. Run this one again right after it.
--
-- It adds a private bucket, two private tables, a trigger on user_reports, four
-- functions that only the server key can call, and four private ones. It replaces:
--   * guest_photo_cleanup, which now also leaves a file alone while a report is
--     about it, or while it still has to be copied for one;
--   * leftover_guests, which passes over a guest with such a file.
-- No row is changed and nothing is deleted by applying this file.
--
-- Check, before and after: the query below, as it stands. It reads only, and shows
-- counts and true or false.
--   Before: ready true, private null, tables 0, functions 0, triggers 0, replaced 0.
--   After:  ready true, private true, tables 2, functions 4, triggers 1, replaced 2.
--   Both:   open_to_app_users 0, without_empty_path 0, tables_open 0, policies 0.
-- If ready is false before, stop: an earlier migration isn't in, or this database
-- may not clear the owner of a stored file.
/*
select
  (to_regprocedure('public.evidence_held(uuid)') is not null
    and has_table_privilege('postgres', 'storage.objects', 'update')
    and exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
      and proname = 'guest_photo_cleanup' and prosrc like '%public.user_reports%')) as ready,
  (select not public from storage.buckets where id = 'report-holds') as private,
  (select count(*) from pg_class where relnamespace = 'private'::regnamespace and relkind = 'r' and relname like 'report_hold%') as tables,
  count(*) filter (where proname like 'report_hold%' and pronamespace = 'public'::regnamespace) as functions,
  (select count(*) from pg_trigger where tgrelid = 'public.user_reports'::regclass and tgname = 'user_reports_hold') as triggers,
  count(*) filter (where proname in ('guest_photo_cleanup', 'leftover_guests') and prosrc like '%private.report_hold_files%') as replaced,
  count(*) filter (where has_function_privilege('anon', oid, 'execute')
    or has_function_privilege('authenticated', oid, 'execute')) as open_to_app_users,
  count(*) filter (where not coalesce(proconfig @> array['search_path=""'], false)) as without_empty_path,
  (select count(*) from pg_class c cross join unnest(array['anon', 'authenticated', 'service_role']) as role
    where c.relnamespace = 'private'::regnamespace and c.relkind = 'r' and c.relname like 'report_hold%'
      and has_table_privilege(role, c.oid, 'select, insert, update, delete')) as tables_open,
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and concat(qual, with_check) not like '%bucket_id = %') as policies
from pg_proc
where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
  and (proname in ('guest_photo_cleanup', 'leftover_guests', 'hold_report', 'keep_deleted_report', 'public_file', 'folder_owner')
    or proname like 'report_hold%');
*/
-- Tested in scripts/report-holds-database.test.ts.

insert into storage.buckets (id, name, public)
values ('report-holds', 'report-holds', false)
on conflict (id) do update set public = false;

-- One row per report, made when the first of its two accounts is deleted. No
-- foreign keys: it has to outlive both accounts and the report.
create table if not exists private.report_holds (
  report_id uuid primary key,
  reporter_id uuid not null,
  target_user_id uuid not null,
  wine_id uuid,
  reason text not null,
  note text not null,
  reported_at timestamptz not null,
  -- display_name, avatar_url, and the wines: id, name, winery, notes, place, photo_urls.
  content jsonb not null,
  held_at timestamptz not null default now(),
  delete_after timestamptz not null default now() + interval '90 days',
  -- True: the daily job never ends this hold, whatever delete_after says.
  legal boolean not null default false
);

-- The photos that belong to it. Copied to report-holds under `held_as`.
--   waiting  not copied yet, or the copy's size isn't confirmed: the original stays
--   held     the copy is confirmed
--   lost     gone before it was copied, or still not copied after 7 days
create table if not exists private.report_hold_files (
  held_as text primary key,
  report_id uuid not null references private.report_holds (report_id) on delete cascade,
  bucket text not null,
  path text not null,
  size bigint,
  state text not null default 'waiting' check (state in ('waiting', 'held', 'lost')),
  tried_at timestamptz,
  -- When the daily job first saw that the account it came from, or the reported one, is gone.
  left_at timestamptz
);
create index if not exists report_hold_files_report_idx on private.report_hold_files (report_id);

alter table private.report_holds enable row level security;
alter table private.report_hold_files enable row level security;
revoke all on private.report_holds, private.report_hold_files from public, anon, authenticated, service_role;

-- '<bucket>/<path>' of a photo's public address, or null for any other address.
create or replace function private.public_file(url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select (regexp_match(url, '/storage/v1/object/public/((?:avatars|wine-photos)/[^?]+)'))[1];
$$;

-- The account whose folder a file is in.
create or replace function private.folder_owner(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select (regexp_match(path, '^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/'))[1]::uuid;
$$;

-- Saves a report and the words it is about. The report is still there, so neither
-- account was deleted before now: the 90 days start again. What is saved stays as it was.
create or replace function private.hold_report(r public.user_reports)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update private.report_holds h set delete_after = now() + interval '90 days'
  where h.report_id = r.id and not h.legal;
  insert into private.report_holds (report_id, reporter_id, target_user_id, wine_id, reason, note, reported_at, content)
  select r.id, r.reporter_id, r.target_user_id, r.wine_id, r.reason, r.note, r.created_at, jsonb_build_object(
    'display_name', (select p.display_name from public.profiles p where p.id = r.target_user_id),
    'avatar_url', (select p.avatar_url from public.profiles p where p.id = r.target_user_id),
    'wines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'name', w.name, 'winery', w.winery, 'notes', w.notes, 'place', w.purchased_at, 'photo_urls', w.photo_urls
      ) order by w.id)
      from public.wines w
      where w.id = r.wine_id or (r.wine_id is null and w.user_id = r.target_user_id)
    ), '[]'::jsonb))
  where not exists (select 1 from private.report_holds h where h.report_id = r.id)
  on conflict (report_id) do nothing;
end;
$$;

-- However an account is deleted, its reports are saved. A report that is deleted
-- while both accounts exist isn't. It lists no files: that is for delete-account.
-- Nothing that goes wrong here may stop the deletion.
create or replace function private.keep_deleted_report()
returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '1s'
as $$
begin
  if (select count(*) from auth.users u where u.id in (old.reporter_id, old.target_user_id)) < 2 then
    perform private.hold_report(old);
  end if;
  return old;
exception when others then
  -- Only the error code: the message could repeat the report.
  raise warning 'A report was not saved when its account was deleted: error %', sqlstate;
  return old;
end;
$$;

drop trigger if exists user_reports_hold on public.user_reports;
create trigger user_reports_hold
  before delete on public.user_reports
  for each row execute function private.keep_deleted_report();

-- For delete-account, before it removes any file: saves every report by or about
-- the account and lists the photos it is about. Returns what still has to be
-- copied for it, its own folder first. Without an account, for the daily job:
-- saves nothing, and returns the 500 files tried longest ago.
create or replace function public.report_hold_start(for_account uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  files jsonb;
begin
  if for_account is not null then
    perform private.hold_report(r) from public.user_reports r
    where r.reporter_id = for_account or r.target_user_id = for_account;

    -- The version, new each time a file is replaced, is part of the name.
    insert into private.report_hold_files (held_as, report_id, bucket, path, size)
    select h.report_id || '/' || encode(sha256(convert_to(concat_ws(' ', o.bucket_id, o.name,
        coalesce(to_jsonb(o) ->> 'version', o.updated_at::text)), 'UTF8')), 'hex')
        || coalesce(lower(substring(o.name from '\.[A-Za-z0-9]{1,5}$')), ''),
      h.report_id, o.bucket_id, o.name, (o.metadata ->> 'size')::bigint
    from private.report_holds h
    cross join lateral (
      select private.public_file(h.content ->> 'avatar_url') as file
      union
      select private.public_file(url)
      from jsonb_array_elements(h.content -> 'wines') as wine, jsonb_array_elements_text(wine -> 'photo_urls') as url
    ) shown
    join storage.objects o on o.bucket_id = split_part(shown.file, '/', 1)
      and o.name = substr(shown.file, strpos(shown.file, '/') + 1)
    where (h.reporter_id = for_account or h.target_user_id = for_account)
      -- Once, at the first deletion; or now, if the trigger saved the report then.
      and (exists (select 1 from public.user_reports r where r.id = h.report_id)
        or not exists (select 1 from private.report_hold_files f where f.report_id = h.report_id))
    on conflict do nothing;
  else
    -- Gone, and nothing was copied.
    update private.report_hold_files f set state = 'lost'
    where f.state = 'waiting'
      and not exists (select 1 from storage.objects o where o.bucket_id = f.bucket and o.name = f.path)
      and not exists (select 1 from storage.objects o where o.bucket_id = 'report-holds' and o.name = f.held_as);
  end if;

  with batch as (
    select f.held_as, f.bucket, f.path, f.size, private.folder_owner(f.path) is not distinct from for_account as own, f.tried_at
    from private.report_hold_files f join private.report_holds h on h.report_id = f.report_id
    where f.state = 'waiting'
      and (for_account is null or for_account in (h.reporter_id, h.target_user_id, private.folder_owner(f.path)))
    order by own desc, f.tried_at nulls first, f.held_as
    limit 500
  ), tried as (
    update private.report_hold_files f set tried_at = clock_timestamp() from batch b where f.held_as = b.held_as
  )
  select jsonb_agg(jsonb_build_object('held_as', b.held_as, 'bucket', b.bucket, 'path', b.path, 'size', b.size)
    order by b.own desc, b.tried_at nulls first, b.held_as) into files
  from batch b;
  return coalesce(files, '[]'::jsonb);
end;
$$;

-- `held`: the copies whose size is confirmed. With an account, also returns the
-- files in its folders that still have to be copied, as '<bucket>/<path>', after
-- clearing their owner: Supabase says it won't delete an account that owns files.
create or replace function public.report_hold_confirm(held text[], for_account uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  keep jsonb;
begin
  update private.report_hold_files f set state = 'held' where f.held_as = any (held) and f.state = 'waiting';
  with kept as (
    update storage.objects o set owner = null, owner_id = null
    from (
      select distinct f.bucket, f.path from private.report_hold_files f
      where f.state = 'waiting' and private.folder_owner(f.path) = for_account
    ) waiting
    where o.bucket_id = waiting.bucket and o.name = waiting.path
    returning o.bucket_id || '/' || o.name as file
  )
  select jsonb_agg(kept.file) into keep from kept;
  return coalesce(keep, '[]'::jsonb);
end;
$$;

-- For the daily job, after it tried to copy. Returns, at most 1,000 of each:
--   originals  '<bucket>/<path>' of files left behind by a deleted account, once
--              they are held, or 7 days on, or when the hold ends
--   copies     everything in report-holds of the holds that end now
create or replace function public.report_hold_due()
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  originals jsonb;
  copies jsonb;
begin
  update private.report_hold_files f set left_at = now()
  from private.report_holds h
  where h.report_id = f.report_id and f.state = 'waiting' and f.left_at is null
    and (not exists (select 1 from auth.users u where u.id = h.target_user_id)
      or not exists (select 1 from auth.users u where u.id = private.folder_owner(f.path)));

  update private.report_hold_files f set state = 'lost'
  from private.report_holds h
  where h.report_id = f.report_id and f.state = 'waiting' and not h.legal
    and (f.left_at < now() - interval '7 days' or h.delete_after <= now());

  select jsonb_agg(due.file) into originals
  from (
    select distinct f.bucket || '/' || f.path as file
    from private.report_hold_files f
    join storage.objects o on o.bucket_id = f.bucket and o.name = f.path
    where f.state <> 'waiting'
      and private.folder_owner(f.path) is not null
      and not exists (select 1 from auth.users u where u.id = private.folder_owner(f.path))
      -- Another report can still be waiting for the same file.
      and not exists (
        select 1 from private.report_hold_files other
        where other.state = 'waiting' and other.bucket = f.bucket and other.path = f.path
      )
    limit 1000
  ) due;

  select jsonb_agg(due.name) into copies
  from (
    select o.name
    from private.report_holds h
    join storage.objects o on o.bucket_id = 'report-holds'
      and o.name collate "C" > h.report_id || '/' and o.name collate "C" < h.report_id || '0'
    where h.delete_after <= now() and not h.legal
    limit 1000
  ) due;

  return jsonb_build_object('originals', coalesce(originals, '[]'::jsonb), 'copies', coalesce(copies, '[]'::jsonb));
end;
$$;

-- Last in the daily job: drops the holds that ended, once none of their files is
-- left. So a file that couldn't be deleted is tried again the next day.
create or replace function public.report_hold_end()
returns integer
language sql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
  with ended as (
    delete from private.report_holds h
    where h.delete_after <= now() and not h.legal
      and not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'report-holds'
          and o.name collate "C" > h.report_id || '/' and o.name collate "C" < h.report_id || '0'
      )
      and not exists (
        select 1 from private.report_hold_files f
        join storage.objects o on o.bucket_id = f.bucket and o.name = f.path
        where f.report_id = h.report_id
          and not exists (select 1 from auth.users u where u.id = private.folder_owner(f.path))
      )
    returning 1
  )
  select count(*)::integer from ended;
$$;

revoke all on function private.public_file(text) from public, anon, authenticated, service_role;
revoke all on function private.folder_owner(text) from public, anon, authenticated, service_role;
revoke all on function private.hold_report(public.user_reports) from public, anon, authenticated, service_role;
revoke all on function private.keep_deleted_report() from public, anon, authenticated, service_role;
revoke all on function public.report_hold_start(uuid) from public, anon, authenticated;
revoke all on function public.report_hold_confirm(text[], uuid) from public, anon, authenticated;
revoke all on function public.report_hold_due() from public, anon, authenticated;
revoke all on function public.report_hold_end() from public, anon, authenticated;
grant execute on function public.report_hold_start(uuid) to service_role;
grant execute on function public.report_hold_confirm(text[], uuid) to service_role;
grant execute on function public.report_hold_due() to service_role;
grant execute on function public.report_hold_end() to service_role;

-- As in 20270117_guest_photos_kept_for_reports.sql, but for `reported`.
create or replace function public.guest_photo_cleanup(for_account uuid default null, max_files integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch bigint[];
  looked_at integer;
  kept integer;
  files text[];
begin
  select array_agg(due.id) into batch
  from (
    select m.id
    from private.guest_photo_moves m
    where m.account_id is not null
      and (for_account is null or m.account_id = for_account)
      and (m.copied_at < now() - interval '7 days'
        or not exists (select 1 from auth.users u where u.id = m.account_id))
      -- Nothing of a banned guest, or of what a banned account took, is cleaned up.
      and not exists (select 1 from auth.users u where u.id in (m.guest_id, m.account_id) and u.banned_until > now())
      -- Nor while a report concerns the move: the same test as `reported` in
      -- private.leftover_guest_kept. Change one, change both (a test compares them).
      -- The guest's wines are a condition of their own, so that they are not looked
      -- up again for every report.
      and not exists (
        select 1 from public.user_reports r
        where r.target_user_id in (m.guest_id, m.account_id) or r.reporter_id = m.guest_id
      )
      and not exists (select 1 from public.wines w join public.user_reports r on r.wine_id = w.id where w.user_id = m.guest_id)
      -- No photos left: once a day is enough, to hear whether the guest is used again.
      and (m.emptied_at is null or m.checked_at < now() - interval '12 hours')
    order by m.checked_at nulls first, m.id
    limit 50
    for update skip locked
  ) due;
  looked_at := coalesce(array_length(batch, 1), 0);

  delete from private.guest_photo_moves m
  where m.id = any (batch) and not private.guest_left_behind(m.guest_id, m.handed_in_at);
  get diagnostics kept = row_count;

  -- Nothing left of that guest's photos. The record stays, for leftover_guests.
  update private.guest_photo_moves m set emptied_at = now()
  where m.id = any (batch) and m.emptied_at is null
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'wine-photos'
        and o.name collate "C" > m.guest_id || '/' and o.name collate "C" < m.guest_id || '0'
    );

  -- The account is gone and so are the photos: nothing is left to wait for, and
  -- the record, which holds the account's ID, goes. Without it the guest stays.
  delete from private.guest_photo_moves m
  where m.id = any (batch)
    and not exists (select 1 from auth.users u where u.id = m.account_id)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'wine-photos'
        and o.name collate "C" > m.guest_id || '/' and o.name collate "C" < m.guest_id || '0'
    );

  update private.guest_photo_moves m set checked_at = clock_timestamp() where m.id = any (batch);

  with there as (
    select o.name, o.created_at, m.account_id
    from private.guest_photo_moves m
    join storage.objects o on o.bucket_id = 'wine-photos'
      and o.name collate "C" > m.guest_id || '/' and o.name collate "C" < m.guest_id || '0'
    where m.id = any (batch)
      and o.name ~ ('^' || m.guest_id || '/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$')
  ),
  named as (
    -- Every wine that names one of them, and whether it belongs to a guest whose wines went to the same account.
    select t.name, bool_or(not exists (
      select 1 from private.guest_photo_moves m
      where m.guest_id = photo.user_id and m.account_id = t.account_id
        and private.guest_left_behind(m.guest_id, m.handed_in_at)
    )) as by_others
    from there t
    join (
      select w.user_id, split_part(split_part(url, '/wine-photos/', 2), '?', 1) as path
      from public.wines w cross join unnest(w.photo_urls) as url
      where exists (select 1 from there)
    ) photo on photo.path = t.name
    group by t.name
  ),
  reported as (
    -- What a report is about: a wine it names, or a wine or the profile of the account it names.
    select private.public_file(url) as file
    from public.user_reports r
    join public.wines w on w.id = r.wine_id or w.user_id = r.target_user_id
    cross join unnest(w.photo_urls) as url
    where exists (select 1 from there)
    union
    select private.public_file(p.avatar_url) from public.user_reports r join public.profiles p on p.id = r.target_user_id
    union
    -- Or what still has to be copied for one.
    select f.bucket || '/' || f.path from private.report_hold_files f where f.state = 'waiting'
  )
  select array_agg(free.name) into files
  from (
    select t.name
    from there t left join named n on n.name = t.name
    where not coalesce(n.by_others, false)
      and (n.name is not null or t.created_at < now() - interval '24 hours')
      and not exists (select 1 from reported r where r.file = 'wine-photos/' || t.name)
    order by t.name
    limit least(greatest(coalesce(max_files, 100), 1), 1000)
  ) free;

  return jsonb_build_object('files', coalesce(to_jsonb(files), '[]'::jsonb), 'moves', looked_at, 'kept', kept);
end;
$$;

-- As in 20270114_leftover_guests.sql, but it passes over a guest whose photo still
-- has to be copied for a report.
create or replace function public.leftover_guests(for_guest uuid default null, most integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  move private.guest_photo_moves;
  why text;
  due uuid[] := '{}';
  kept jsonb := '{}'::jsonb;
  waiting integer;
begin
  if for_guest is null then
    select count(*) into waiting from private.guest_photo_moves m where m.handed_in_at > now() - interval '30 days';
    if waiting > 0 then
      kept := jsonb_build_object('too_soon', waiting);
    end if;
  end if;
  for move in
    select m.* from private.guest_photo_moves m
    where m.account_id is not null
      and (m.guest_id = for_guest or (for_guest is null and m.handed_in_at <= now() - interval '30 days'))
      and not exists (
        select 1 from private.report_hold_files f
        where f.state = 'waiting' and private.folder_owner(f.path) = m.guest_id
      )
    order by m.deletion_checked_at nulls first, m.id
    limit 200
  loop
    exit when cardinality(due) >= least(greatest(coalesce(most, 20), 1), 20);
    why := private.leftover_guest_kept(move);
    if why is null then
      due := due || move.guest_id;
    else
      kept := jsonb_set(kept, array[why], to_jsonb(coalesce((kept ->> why)::integer, 0) + 1));
    end if;
    if for_guest is null then
      update private.guest_photo_moves m set deletion_checked_at = clock_timestamp() where m.id = move.id;
    end if;
  end loop;
  return jsonb_build_object('due', to_jsonb(due), 'kept', kept);
end;
$$;

-- To undo (the bucket and the two tables stay, with what is held in them, and
-- nothing ends a hold any more: empty and drop them by hand). First run the parts
-- of 20270117_guest_photos_kept_for_reports.sql and 20270114_leftover_guests.sql
-- that create guest_photo_cleanup and leftover_guests again, then:
--   drop trigger if exists user_reports_hold on public.user_reports;
--   drop function if exists private.keep_deleted_report();
--   drop function if exists private.hold_report(public.user_reports);
--   drop function if exists public.report_hold_start(uuid);
--   drop function if exists public.report_hold_confirm(text[], uuid);
--   drop function if exists public.report_hold_due();
--   drop function if exists public.report_hold_end();
--   drop function if exists private.public_file(text);
--   drop function if exists private.folder_owner(text);
