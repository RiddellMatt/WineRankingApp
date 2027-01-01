-- Issue #1030: a guest account whose wines were all brought into another account
-- is deleted 30 days later. This file only says which guests that are. The daily
-- clean-scan-uploads deletes them, and only once DELETE_LEFTOVER_GUESTS is "on".
--
-- Needs Matt's OK in chat before it is applied. Apply it before deploying
-- clean-scan-uploads from the same change. It depends on no migration still
-- waiting, and every app build and function works with or without it. It can be
-- run twice.
--
-- It changes three things that are there:
--   * private.guest_photo_moves gets two empty columns;
--   * guest_photo_cleanup keeps the record of a move once the guest's photos are
--     gone, where it used to drop it, until the account that took them is gone
--     too. It no longer lists files while the guest or that account is banned;
--   * public.wines gets a trigger: the database, not the app, says when a wine
--     was added (created_at) and last changed (updated_at). It touches those two
--     columns only, and no row is changed by applying this file.
-- And it adds two functions. Neither deletes anything.
--
-- Check, before and after (read-only). Before: columns 0, functions 1, keeps_record
-- false, stamps_wine_times 0. After: columns 2, functions 2, private_functions 1,
-- open_to_app_users 0, without_empty_path 0, keeps_record true, stamps_wine_times 1.
--   select (select count(*) from information_schema.columns where table_schema = 'private'
--       and table_name = 'guest_photo_moves' and column_name in ('emptied_at', 'deletion_checked_at')) as columns,
--     count(*) filter (where pronamespace = 'public'::regnamespace) as functions,
--     count(*) filter (where pronamespace = 'private'::regnamespace) as private_functions,
--     count(*) filter (where has_function_privilege('anon', oid, 'execute')
--       or has_function_privilege('authenticated', oid, 'execute')) as open_to_app_users,
--     count(*) filter (where (pronamespace = 'public'::regnamespace and not prosecdef)
--       or proconfig is distinct from array['search_path=""']) as without_empty_path,
--     bool_or(proname = 'guest_photo_cleanup' and prosrc like '%emptied_at%') as keeps_record,
--     (select count(*) from pg_trigger where tgrelid = 'public.wines'::regclass and tgname = 'wines_stamp_times') as stamps_wine_times
--   from pg_proc where (pronamespace = 'public'::regnamespace and proname in ('guest_photo_cleanup', 'leftover_guests'))
--     or (pronamespace = 'private'::regnamespace and proname = 'leftover_guest_kept');
--
-- Tested in scripts/leftover-guests-database.test.ts.

-- emptied_at: nothing was left of the guest's photos.
-- deletion_checked_at: when leftover_guests last looked at this one.
alter table private.guest_photo_moves add column if not exists emptied_at timestamptz;
alter table private.guest_photo_moves add column if not exists deletion_checked_at timestamptz;

-- leftover_guest_kept goes by when a wine was added and changed. The app sends
-- neither, but without this it could, and a change would leave no trace.
create or replace function private.stamp_wine_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if current_user in ('anon', 'authenticated') then
      new.created_at := old.created_at;
    end if;
  elsif current_user in ('anon', 'authenticated') then
    new.created_at := now();
    new.updated_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_wine_times() from public, anon, authenticated, service_role;

drop trigger if exists wines_stamp_times on public.wines;
create trigger wines_stamp_times
  before insert or update on public.wines
  for each row execute function private.stamp_wine_times();

-- As in 20270112_guest_photo_moves.sql, but for `emptied_at` and bans.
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
  )
  select array_agg(free.name) into files
  from (
    select t.name
    from there t left join named n on n.name = t.name
    where not coalesce(n.by_others, false)
      and (n.name is not null or t.created_at < now() - interval '24 hours')
    order by t.name
    limit least(greatest(coalesce(max_files, 100), 1), 1000)
  ) free;

  return jsonb_build_object('files', coalesce(to_jsonb(files), '[]'::jsonb), 'moves', looked_at, 'kept', kept);
end;
$$;

-- Why this guest is kept, or null: only then may the guest be deleted. Each rule
-- keeps the guest unless it is certain, so a null or an error keeps them too.
--   too_soon     not handed in, less than 30 days ago, or the copies aren't a week old
--   saved        no guest any more: they saved their account
--   used         signed in, renewed, added a photo or added or changed a wine since
--   no_account   the account that took the wines is gone
--   banned       this guest or that account is banned
--   pro          has Pro, or there is no profile to tell
--   reported     a report names this guest, one of their wines or the account that
--                took them, or is by this guest. Their files can be evidence (#828).
--   received     another guest's wines went to this one, and that is still open
--   photo_needed a wine of someone else still shows a photo from this guest's folder
--   wine_missing, photo_missing   see the end
--   unreadable   something failed
create or replace function private.leftover_guest_kept(move private.guest_photo_moves)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  guest constant uuid := move.guest_id;
  account constant uuid := move.account_id;
  blank constant text := E' \t\r\n';
  brought record;
  found_id uuid;
  taken uuid[] := '{}';
begin
  if (account is not null and move.handed_in_at <= now() - interval '30 days'
      and move.copied_at <= now() - interval '7 days') is not true then
    return 'too_soon';
  end if;
  if not exists (select 1 from auth.users u where u.id = guest and u.is_anonymous) then
    return 'saved';
  end if;
  if private.guest_left_behind(guest, move.handed_in_at) is not true
    or exists (select 1 from public.wines w where w.user_id = guest and greatest(w.created_at, w.updated_at) > move.handed_in_at)
  then
    return 'used';
  end if;
  if not exists (select 1 from auth.users u where u.id = account) then
    return 'no_account';
  end if;
  if exists (select 1 from auth.users u where u.id in (guest, account) and u.banned_until > now()) then
    return 'banned';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = guest and p.is_pro is false and (p.pro_until is null or p.pro_until <= now())
  ) then
    return 'pro';
  end if;
  if exists (
    select 1 from public.user_reports r
    where r.target_user_id in (guest, account) or r.reporter_id = guest
      or r.wine_id in (select w.id from public.wines w where w.user_id = guest)
  ) then
    return 'reported';
  end if;
  if exists (select 1 from private.guest_photo_moves m where m.account_id = guest) then
    return 'received';
  end if;
  if exists (
    select 1 from public.wines w
    where w.user_id <> guest and array_to_string(w.photo_urls, ' ') like '%/' || guest || '/%'
  ) then
    return 'photo_needed';
  end if;

  -- Every wine of the guest is in the account, each as a wine of its own. Bringing
  -- a wine over gives it a new id and changes nothing else, so the same name,
  -- producer, vintage and list aren't enough: the moment it was added has to be the
  -- same as well. And its row in the account has to be as new as the ticket, which
  -- the guest's app asked for before the wines could be brought, and as the last
  -- change of the guest's wine, which is brought after that. A row that hasn't been
  -- changed since it was added must also have the same scores, price and tasting
  -- dates. Otherwise a bottle the account had already, from the same imported file
  -- for one, would pass for one that still waits on a phone for Pro.
  -- The match has a rating if the guest's has one, the guest's note is in its
  -- note, and it shows a copy of each photo, stored in the account's own folder
  -- under the same file name.
  for brought in
    select g.id,
      -- The plainest match first, so that a fuller one is left for a wine that needs it.
      array_agg(w.id order by length(w.notes), cardinality(w.photo_urls), w.id) filter (where w.id is not null and pictures.copied) as fits,
      count(w.id) > 0 as without_photos
    from public.wines g
    left join public.wines w
      on w.user_id = account
      and w.name = g.name
      and w.winery = g.winery
      and coalesce(w.vintage, -1) = coalesce(g.vintage, -1)
      and w.status = g.status
      and w.added_at = g.added_at
      and w.created_at >= move.created_at
      and w.created_at >= greatest(g.created_at, g.updated_at)
      -- Once the account's row is changed, a difference is the person's own edit.
      and (w.updated_at > w.created_at or (
        coalesce(w.rating_enjoyment, w.rating) = coalesce(g.rating_enjoyment, g.rating)
        and coalesce(w.rating_value, 0) = coalesce(g.rating_value, 0)
        and coalesce(w.rating_buy_again, 0) = coalesce(g.rating_buy_again, 0)
        and round(coalesce(w.price, 0), 2) = round(coalesce(g.price, 0), 2)
        and coalesce(w.glass_price, 0) = coalesce(g.glass_price, 0)
        and w.tried_on is not distinct from g.tried_on
        and w.pours = g.pours
      ))
      and (not coalesce(g.rating_enjoyment, g.rating) > 0 or coalesce(w.rating_enjoyment, w.rating) > 0)
      and (btrim(g.notes, blank) = '' or strpos(w.notes, btrim(g.notes, blank)) > 0)
    left join lateral (
      select not exists (
        select 1
        from unnest(g.photo_urls) as url
        -- Null for an address that isn't <account>/<wine>/<photo>.jpg: no copy is ever found for it.
        cross join lateral (select account || '/' || w.id || '/' || (regexp_match(
          split_part(split_part(url, '/wine-photos/', 2), '?', 1),
          '^[0-9a-f-]{36}/[0-9a-f-]{36}/([0-9a-f-]{36}\.jpg)$'))[1] as path) own
        where not exists (
            select 1 from unnest(w.photo_urls) as shown
            where split_part(split_part(shown, '/wine-photos/', 2), '?', 1) = own.path
          )
          or not exists (
            select 1 from storage.objects o
            where o.bucket_id = 'wine-photos' and o.name collate "C" = own.path
          )
      ) as copied
    ) pictures on true
    where g.user_id = guest
    group by g.id
    -- The ones with the least choice first. A pairing missed this way only keeps the guest.
    order by cardinality(array_agg(w.id) filter (where w.id is not null and pictures.copied)), cardinality(g.photo_urls) desc, length(g.notes) desc, g.id
  loop
    select fit.id into found_id
    from unnest(brought.fits) with ordinality as fit (id, place)
    where fit.id <> all (taken)
    order by fit.place limit 1;
    if found_id is null then
      return case when brought.fits is null and brought.without_photos then 'photo_missing' else 'wine_missing' end;
    end if;
    taken := taken || found_id;
  end loop;
  return null;
exception when others then
  return 'unreadable';
end;
$$;

-- For the daily clean-scan-uploads. Returns
--   due: up to `most` guests who may be deleted now
--   kept: how many are kept, by reason
-- With `for_guest`, only that one: asked again right before each step of a
-- deletion. Without it, it looks at up to 200 guests whose 30 days are over, the
-- one it looked at longest ago first, so one that fails or stays holds up no other.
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

revoke all on function private.leftover_guest_kept(private.guest_photo_moves) from public, anon, authenticated, service_role;
revoke all on function public.leftover_guests(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.leftover_guests(uuid, integer) to service_role;

-- To undo (a deleted guest doesn't come back, and neither does a dropped record). First run the part of
-- 20270112_guest_photo_moves.sql that creates guest_photo_cleanup again, then:
--   drop function if exists public.leftover_guests(uuid, integer);
--   drop function if exists private.leftover_guest_kept(private.guest_photo_moves);
--   drop trigger if exists wines_stamp_times on public.wines;
--   drop function if exists private.stamp_wine_times();
--   alter table private.guest_photo_moves drop column if exists deletion_checked_at;
--   alter table private.guest_photo_moves drop column if exists emptied_at;
