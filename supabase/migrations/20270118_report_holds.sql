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
-- It adds a private bucket, two private tables, a column and three triggers on
-- user_reports, five functions that only the server key can call, and seven private
-- ones. It replaces:
--   * guest_photo_cleanup, which now also leaves a file alone while a report is
--     about it, or while it still has to be copied for one;
--   * leftover_guests, which passes over a guest with such a file.
-- No row is changed and nothing is deleted by applying this file.
--
-- Just before applying: how many reports name no wine. From then on a report says
-- whether its wine was removed (wine_removed); these can't tell, so they count as
-- reports about the account. It reads only, and shows one number.
--   select count(*) from public.user_reports where wine_id is null;
--
-- Check, before and after: the query below, as it stands. It reads only, and shows
-- counts and true or false.
--   Before: ready true, private null, tables 0, columns 0, functions 0, triggers 0, replaced 0.
--   After:  ready true, private true, tables 2, columns 1, functions 5, triggers 3, replaced 2.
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
  (select count(*) from pg_attribute where attrelid = 'public.user_reports'::regclass and attname = 'wine_removed' and not attisdropped) as columns,
  count(*) filter (where proname like 'report_hold%' and pronamespace = 'public'::regnamespace) as functions,
  (select count(*) from pg_trigger where tgrelid = 'public.user_reports'::regclass and tgname in ('user_reports_hold', 'user_reports_id', 'user_reports_wine_removed')) as triggers,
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
  and (proname in ('guest_photo_cleanup', 'leftover_guests', 'hold_report', 'keep_deleted_report', 'new_report_id', 'note_removed_wine', 'public_file', 'folder_owner')
    or proname like 'report_hold%');
*/
-- Tested in scripts/report-holds-database.test.ts.

insert into storage.buckets (id, name, public)
values ('report-holds', 'report-holds', false)
on conflict (id) do update set public = false;

-- True: the report was about a wine, and that wine is gone. So it isn't taken for a
-- report about the whole account, which names no wine either.
alter table public.user_reports add column if not exists wine_removed boolean not null default false;

create or replace function private.note_removed_wine()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.wine_removed := true;
  return new;
end;
$$;

-- The foreign key's "on delete set null" fires it too.
drop trigger if exists user_reports_wine_removed on public.user_reports;
create trigger user_reports_wine_removed
  before update of wine_id on public.user_reports
  for each row when (old.wine_id is not null and new.wine_id is null)
  execute function private.note_removed_wine();

-- The server gives a report its ID, as it already did for every report the app
-- sends. A report that comes with one is saved all the same, under a new ID.
create or replace function private.new_report_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.id := gen_random_uuid();
  end if;
  return new;
end;
$$;

drop trigger if exists user_reports_id on public.user_reports;
create trigger user_reports_id
  before insert on public.user_reports
  for each row execute function private.new_report_id();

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
  -- Its photos: held_as in report_hold_files. Null: not looked up yet.
  files text[],
  held_at timestamptz not null default now(),
  delete_after timestamptz not null default now() + interval '90 days',
  -- True: the daily job never ends this hold, whatever delete_after says.
  legal boolean not null default false
);

-- The photos they are about. One row, and one copy in report-holds under `held_as`,
-- for each version of a file, however many holds name it.
--   waiting  not copied yet, or the copy's size isn't confirmed: the original stays
--   held     the copy is confirmed
--   lost     gone before it was copied, or still not copied after 7 days
create table if not exists private.report_hold_files (
  held_as text primary key,
  bucket text not null,
  path text not null,
  -- New each time a file is replaced.
  version text not null,
  size bigint,
  state text not null default 'waiting' check (state in ('waiting', 'held', 'lost')),
  tried_at timestamptz,
  -- When the daily job first saw that the account it came from, or a reported one, is gone.
  left_at timestamptz
);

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

-- The files that a hold which hasn't ended names. Nothing else is copied or kept.
create or replace function private.report_hold_live_files()
returns setof text
language sql
stable
set search_path = ''
as $$
  select distinct unnest(h.files) from private.report_holds h where h.legal or h.delete_after > now();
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
  where h.report_id = r.id and h.reporter_id = r.reporter_id and h.target_user_id = r.target_user_id and not h.legal;
  insert into private.report_holds (report_id, reporter_id, target_user_id, wine_id, reason, note, reported_at, content)
  select r.id, r.reporter_id, r.target_user_id, r.wine_id, r.reason, r.note, r.created_at, jsonb_build_object(
    'display_name', (select p.display_name from public.profiles p where p.id = r.target_user_id),
    'avatar_url', (select p.avatar_url from public.profiles p where p.id = r.target_user_id),
    'wines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'name', w.name, 'winery', w.winery, 'notes', w.notes, 'place', w.purchased_at, 'photo_urls', w.photo_urls
      ) order by w.id)
      from public.wines w
      -- Bringing a guest's wine over makes a new wine, so the reported one is always the reported account's.
      where w.user_id = r.target_user_id and (w.id = r.wine_id or (r.wine_id is null and not r.wine_removed))
    ), '[]'::jsonb))
  where not exists (select 1 from private.report_holds h where h.report_id = r.id)
  on conflict (report_id) do nothing;
end;
$$;

-- However an account is deleted, its reports are saved. A report that is deleted
-- while both accounts exist isn't. It looks up no files: that is for delete-account.
-- Nothing that goes wrong here may stop the deletion, or hold it up more than once:
-- after one wait for a lock, the deletion's other reports are saved only if that
-- takes no waiting, and after a cancelled statement they are passed over.
create or replace function private.keep_deleted_report()
returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '1s'
as $$
declare
  -- Lasts until the end of the transaction.
  may_wait text := coalesce(nullif(current_setting('report_holds.may_wait', true), ''), '1s');
begin
  if may_wait = 'stop' then
    return old;
  end if;
  perform set_config('lock_timeout', may_wait, true);
  if (select count(*) from auth.users u where u.id in (old.reporter_id, old.target_user_id)) < 2 then
    perform private.hold_report(old);
  end if;
  return old;
exception
  -- Not among the "others": a statement timeout, for one.
  when query_canceled then
    perform set_config('report_holds.may_wait', 'stop', true);
    raise warning 'Reports were not saved when their account was deleted: cancelled';
    return old;
  when others then
    if sqlstate = '55P03' then
      perform set_config('report_holds.may_wait', '1ms', true);
    end if;
    -- Only the error code: the message could repeat the report.
    raise warning 'A report was not saved when its account was deleted: error %', sqlstate;
    return old;
end;
$$;

drop trigger if exists user_reports_hold on public.user_reports;
create trigger user_reports_hold
  before delete on public.user_reports
  for each row execute function private.keep_deleted_report();

-- For delete-account, first and in a call of its own: saves every report by or
-- about the account. False: no hold concerns this account, and there is nothing
-- more to do.
create or replace function public.report_hold_save(for_account uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
begin
  perform private.hold_report(r) from (
    select * from public.user_reports r
    where r.reporter_id = for_account or r.target_user_id = for_account
    order by r.id
  ) r;
  return exists (select 1 from private.report_holds h where for_account in (h.reporter_id, h.target_user_id))
    or exists (select 1 from private.report_hold_files f where f.state = 'waiting' and private.folder_owner(f.path) = for_account);
end;
$$;

-- For delete-account, after report_hold_save and before it removes any file: looks
-- up the photos its holds are about. Returns what still has to be copied for it, its
-- own folder first. Without an account, for the daily job: looks nothing up, and
-- returns the 500 files tried longest ago.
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
    -- Always in this order, so that two deletions at once wait for each other.
    perform 1 from private.report_holds h
    where for_account in (h.reporter_id, h.target_user_id) order by h.report_id for update;

    -- Many reports can be about the same content: the photos of one stand for all of them.
    with mine as materialized (
      select min(h.report_id::text)::uuid as one, array_agg(h.report_id) as reports from private.report_holds h
      where for_account in (h.reporter_id, h.target_user_id) and (h.legal or h.delete_after > now())
        -- Once, at the first deletion; or now, if the trigger saved the report then.
        and (h.files is null or exists (select 1 from public.user_reports r where r.id = h.report_id))
      group by md5(h.content::text)
    ), shown as materialized (
      select h.report_id as one, h.content ->> 'avatar_url' as url from mine m join private.report_holds h on h.report_id = m.one
      union all
      select h.report_id, url
      from mine m join private.report_holds h on h.report_id = m.one,
        jsonb_array_elements(h.content -> 'wines') as wine, jsonb_array_elements_text(wine -> 'photo_urls') as url
    ), found as materialized (
      select a.url, o.bucket_id as bucket, o.name as path, coalesce(to_jsonb(o) ->> 'version', o.updated_at::text) as version,
        (o.metadata ->> 'size')::bigint as size
      from (select u.url, private.public_file(u.url) as file from (select distinct s.url from shown s) u) a
      join storage.objects o on o.bucket_id = split_part(a.file, '/', 1)
        and o.name = substr(a.file, strpos(a.file, '/') + 1)
    ), known as materialized (
      select f.held_as, f.bucket, f.path, f.version from private.report_hold_files f
      where f.held_as in (select private.report_hold_live_files())
    ), added as (
      -- In a folder named after the account whose folder the original is in.
      insert into private.report_hold_files (held_as, bucket, path, version, size)
      select split_part(f.path, '/', 1) || '/' || gen_random_uuid() || coalesce(lower(substring(f.path from '\.[A-Za-z0-9]{1,5}$')), ''),
        f.bucket, f.path, f.version, f.size
      from (select distinct f.bucket, f.path, f.version, f.size from found f) f
      where not exists (select 1 from known k where (k.bucket, k.path, k.version) = (f.bucket, f.path, f.version))
      returning held_as, bucket, path, version
    ), named as (
      select s.one, array_agg(distinct k.held_as) as files
      from shown s join found f on f.url = s.url
      join (select * from known union all select * from added) k on (k.bucket, k.path, k.version) = (f.bucket, f.path, f.version)
      group by s.one
    )
    update private.report_holds h
    set files = array(select unnest(h.files) union select unnest(n.files) order by 1)
    from mine m left join named n on n.one = m.one
    where h.report_id = any (m.reports);
  else
    -- Gone, and nothing was copied.
    update private.report_hold_files f set state = 'lost'
    where f.state = 'waiting'
      and not exists (select 1 from storage.objects o where o.bucket_id = f.bucket and o.name = f.path)
      and not exists (select 1 from storage.objects o where o.bucket_id = 'report-holds' and o.name = f.held_as);
  end if;

  with batch as (
    select f.held_as, f.bucket, f.path, f.size, private.folder_owner(f.path) is not distinct from for_account as own, f.tried_at
    from private.report_hold_files f
    where f.state = 'waiting'
      -- Not for a hold that has ended.
      and f.held_as in (select private.report_hold_live_files())
      and (for_account is null or private.folder_owner(f.path) = for_account
        or f.held_as in (select unnest(h.files) from private.report_holds h where for_account in (h.reporter_id, h.target_user_id)))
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
        and f.held_as in (select private.report_hold_live_files())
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
--   copies     everything in report-holds that no hold names, or only ended ones.
--              So also a copy that came in after its hold was gone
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
  where f.state = 'waiting' and f.left_at is null
    and (not exists (select 1 from auth.users u where u.id = private.folder_owner(f.path))
      or f.held_as in (
        select unnest(h.files) from private.report_holds h
        where not exists (select 1 from auth.users u where u.id = h.target_user_id)
      ));

  update private.report_hold_files f set state = 'lost'
  where f.state = 'waiting'
    and (f.held_as not in (select private.report_hold_live_files())
      or (f.left_at < now() - interval '7 days'
        and f.held_as not in (select unnest(h.files) from private.report_holds h where h.legal)));

  select jsonb_agg(due.file) into originals
  from (
    select distinct f.bucket || '/' || f.path as file
    from private.report_hold_files f
    join storage.objects o on o.bucket_id = f.bucket and o.name = f.path
    where f.state <> 'waiting'
      and private.folder_owner(f.path) is not null
      and not exists (select 1 from auth.users u where u.id = private.folder_owner(f.path))
      -- Another version of it can still be waiting.
      and not exists (
        select 1 from private.report_hold_files other
        where other.state = 'waiting' and other.bucket = f.bucket and other.path = f.path
      )
    limit 1000
  ) due;

  select jsonb_agg(due.name) into copies
  from (
    select o.name from storage.objects o
    where o.bucket_id = 'report-holds' and o.name not in (select private.report_hold_live_files())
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
  delete from private.report_hold_files f
  where f.held_as not in (select private.report_hold_live_files())
    and not exists (select 1 from storage.objects o where o.bucket_id = 'report-holds' and o.name = f.held_as)
    and (exists (select 1 from auth.users u where u.id = private.folder_owner(f.path))
      or not exists (select 1 from storage.objects o where o.bucket_id = f.bucket and o.name = f.path));

  with ended as (
    delete from private.report_holds h
    where h.delete_after <= now() and not h.legal
      and not exists (
        select 1 from private.report_hold_files f
        where f.held_as = any (h.files) and f.held_as not in (select private.report_hold_live_files())
      )
    returning 1
  )
  select count(*)::integer from ended;
$$;

revoke all on function private.note_removed_wine() from public, anon, authenticated, service_role;
revoke all on function private.new_report_id() from public, anon, authenticated, service_role;
revoke all on function private.report_hold_live_files() from public, anon, authenticated, service_role;
revoke all on function private.public_file(text) from public, anon, authenticated, service_role;
revoke all on function private.folder_owner(text) from public, anon, authenticated, service_role;
revoke all on function private.hold_report(public.user_reports) from public, anon, authenticated, service_role;
revoke all on function private.keep_deleted_report() from public, anon, authenticated, service_role;
revoke all on function public.report_hold_save(uuid) from public, anon, authenticated;
revoke all on function public.report_hold_start(uuid) from public, anon, authenticated;
revoke all on function public.report_hold_confirm(text[], uuid) from public, anon, authenticated;
revoke all on function public.report_hold_due() from public, anon, authenticated;
revoke all on function public.report_hold_end() from public, anon, authenticated;
grant execute on function public.report_hold_save(uuid) to service_role;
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
--   drop trigger if exists user_reports_id on public.user_reports;
--   drop trigger if exists user_reports_wine_removed on public.user_reports;
--   drop function if exists private.keep_deleted_report();
--   drop function if exists private.new_report_id();
--   drop function if exists private.note_removed_wine();
--   drop function if exists private.hold_report(public.user_reports);
--   drop function if exists public.report_hold_save(uuid);
--   drop function if exists public.report_hold_start(uuid);
--   drop function if exists public.report_hold_confirm(text[], uuid);
--   drop function if exists public.report_hold_due();
--   drop function if exists public.report_hold_end();
--   drop function if exists private.report_hold_live_files();
--   drop function if exists private.public_file(text);
--   drop function if exists private.folder_owner(text);
--   alter table public.user_reports drop column if exists wine_removed;
