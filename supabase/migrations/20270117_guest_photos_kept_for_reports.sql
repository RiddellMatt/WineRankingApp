-- Issue #1082: photos are kept while a report concerns the account. The clean-up
-- of a guest's photos, after their wines went to another account, leaves a move
-- alone while a report
--   * is about the guest, or about the account that took the wines;
--   * is by the guest; or
--   * names one of the guest's wines.
-- This is the test private.leftover_guest_kept already has, as `reported`. Once
-- there is no such report, the clean-up goes on with that move as before.
--
-- Needs Matt's OK in chat before it is applied. Apply it, and run the check below,
-- before DELETE_LEFTOVER_GUESTS is set to "on". It needs 20270114_leftover_guests.sql
-- and no migration still waiting. No function deploy or app build goes with it. It
-- can be run twice.
--
-- Warning: 20270112_guest_photo_moves.sql and 20270114_leftover_guests.sql have
-- earlier versions of this function. Running either again after this one (they can
-- be run twice) brings that version back. Run this one again right after it.
--
-- It replaces one function, public.guest_photo_cleanup, and adds two conditions to
-- it, next to the one for bans. So a move that is kept takes no place in a batch,
-- and its record stays. No row, table, trigger or other function is changed, and
-- nothing is deleted by applying this file.
--
-- Check, before and after: the query below, as it stands. It reads only, and shows
-- counts and true or false.
--   Before: keeps_reported false.
--   After:  keeps_reported true.
--   Both:   functions 1, keeps_banned true, keeps_record true, open_to_app_users 0,
--           open_to_server 1, without_empty_path 0. `reported_moves` is how many
--           moves a report concerns now: any number, the same before and after.
-- If keeps_banned or keeps_record is false before, stop: 20270114 isn't in.
/*
select count(*) as functions,
  bool_or(prosrc like '%public.user_reports%') as keeps_reported,
  bool_or(prosrc like '%banned_until%') as keeps_banned,
  bool_or(prosrc like '%emptied_at%') as keeps_record,
  count(*) filter (where has_function_privilege('anon', oid, 'execute')
    or has_function_privilege('authenticated', oid, 'execute')) as open_to_app_users,
  count(*) filter (where has_function_privilege('service_role', oid, 'execute')) as open_to_server,
  count(*) filter (where not prosecdef or proconfig is distinct from array['search_path=""']) as without_empty_path,
  (select count(*) from private.guest_photo_moves m where m.account_id is not null and exists (
    select 1 from public.user_reports r
    where r.target_user_id in (m.guest_id, m.account_id) or r.reporter_id = m.guest_id
      or r.wine_id in (select w.id from public.wines w where w.user_id = m.guest_id))) as reported_moves
from pg_proc
where pronamespace = 'public'::regnamespace and proname = 'guest_photo_cleanup';
*/
-- Tested in scripts/leftover-guests-database.test.ts.

-- As in 20270114_leftover_guests.sql, but for reports.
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

revoke all on function public.guest_photo_cleanup(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.guest_photo_cleanup(uuid, integer) to service_role;

-- To undo: run the part of 20270114_leftover_guests.sql that creates
-- public.guest_photo_cleanup again. Running that whole file again does the same,
-- also when no undo was meant, and then 20270116_leftover_guest_same_values.sql
-- has to be run again too.
