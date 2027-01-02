-- Issue #1095: a guest whose wines were brought into another account is only due
-- for deletion while that account holds every one of them with the same values.
-- Before, a wine changed in the account since it was added could stand for one
-- that still waits on a phone for Pro, and the guest's own change went with them.
--
-- Needs Matt's OK in chat before it is applied. Apply it, and run the check below,
-- before DELETE_LEFTOVER_GUESTS is set to "on". It needs 20270114_leftover_guests.sql
-- and no other waiting migration. No function deploy or app build goes with it. It
-- can be run twice.
--
-- Warning: 20270114_leftover_guests.sql has the earlier rule. Running that file
-- again after this one (it can be run twice) brings the earlier rule back. Run
-- this one again right after it.
--
-- It replaces one function, private.leftover_guest_kept, which only reads. No row,
-- table, trigger or other function is changed, and nothing is deleted. It keeps every
-- guest the earlier version kept, and more: also one whose moved wine was edited in the account.
--
-- Check, before and after: the query below, as it stands. It reads only, and shows
-- counts and column names.
--   Before: functions 1, same_values false, edited_rows_pass true.
--   After:  functions 1, same_values true, edited_rows_pass false.
--   Both:   open_to_app_users 0, without_empty_path 0, new_columns null, and in
--           `guests` no "unreadable". "due" may only go down from before to after.
-- If new_columns names any, stop: a column this file doesn't know is compared too,
-- and if its value always differs between two accounts, no guest would ever be due.
/*
select count(*) as functions,
  bool_or(prosrc like '%w.compared = g.compared%') as same_values,
  bool_or(prosrc like '%w.updated_at > w.created_at%') as edited_rows_pass,
  count(*) filter (where has_function_privilege('anon', oid, 'execute')
    or has_function_privilege('authenticated', oid, 'execute')) as open_to_app_users,
  count(*) filter (where proconfig is distinct from array['search_path=""']) as without_empty_path,
  (select string_agg(column_name, ', ' order by column_name) from information_schema.columns
    where table_schema = 'public' and table_name = 'wines' and column_name not in (
      'id', 'user_id', 'name', 'winery', 'vintage', 'type', 'varietal', 'region', 'price', 'glass_price', 'bottle_price', 'rating',
      'rating_enjoyment', 'rating_value', 'rating_buy_again', 'rating_scale', 'notes', 'tasting_tags', 'with_friend_ids', 'compared_with_ids',
      'purchased_at', 'tried_on', 'pours', 'photo_urls', 'taste', 'taste_source', 'status', 'added_at', 'created_at', 'updated_at')) as new_columns,
  (select coalesce(jsonb_object_agg(why, guests), '{}') from (
    select coalesce(private.leftover_guest_kept(m), 'due') as why, count(*) as guests
    from private.guest_photo_moves m where m.account_id is not null group by 1) each) as guests
from pg_proc
where pronamespace = 'private'::regnamespace and proname = 'leftover_guest_kept';
*/
-- Tested in scripts/leftover-guests-database.test.ts.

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
  -- The only columns of a wine that may differ. Every other one is compared, and
  -- so is one added later. Add a name here only if losing its value loses nothing:
  --   id, user_id, created_at, updated_at   the row's own
  --   photo_urls                            each photo has a copy: its own rule below
  --   with_friend_ids                       the guest's friends, which the app doesn't bring over
  --   rating                                worked out from the scores and the account's ranking preference
  not_compared constant text[] := array['id', 'user_id', 'created_at', 'updated_at', 'photo_urls', 'with_friend_ids', 'rating'];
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

  -- Every wine of the guest is in the account with the same values, each as a wine
  -- of its own. So whatever still waits on a phone, a deletion removes no value of
  -- a wine that the account doesn't hold too (#1095). That a row was changed in the
  -- account since is no excuse: what differs may be the guest's own change.
  -- The row also has to be as new as the ticket, which the guest's app asked for
  -- before the wines could be brought, and as the last change of the guest's wine.
  -- And it shows a copy of each photo, stored in the account's own folder under the
  -- same file name.
  for brought in
    with bottles as materialized (
      select x.id, x.user_id, x.created_at, x.updated_at, x.photo_urls,
        -- As the app writes them: a note's outer blanks, a third decimal of a price
        -- and 0 for "no price" or "no value score" mean nothing. An enjoyment score
        -- of 0 beside a rating is no answer, so the rating stands for it. The wine
        -- ids in compared_with_ids are brought over as they are, in order.
        ((to_jsonb(x) - not_compared) || jsonb_build_object(
          'notes', btrim(x.notes, blank),
          'rating_enjoyment', coalesce(nullif(x.rating_enjoyment, 0), x.rating),
          'rating_value', coalesce(x.rating_value, 0),
          'price', round(coalesce(x.price, 0), 2),
          'glass_price', coalesce(x.glass_price, 0),
          'bottle_price', coalesce(x.bottle_price, 0)
        )) as compared
      from public.wines x
      where x.user_id in (guest, account)
    )
    select g.id,
      -- The plainest match first, so that a fuller one is left for a wine that needs it.
      array_agg(w.id order by cardinality(w.photo_urls), w.id) filter (where w.id is not null and pictures.copied) as fits,
      count(w.id) > 0 as without_photos
    from bottles g
    left join bottles w
      on w.user_id = account
      and w.compared = g.compared
      and w.created_at >= move.created_at
      and w.created_at >= greatest(g.created_at, g.updated_at)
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
    group by g.id, g.photo_urls
    -- The ones with the least choice first. A pairing missed this way only keeps the guest.
    order by cardinality(array_agg(w.id) filter (where w.id is not null and pictures.copied)), cardinality(g.photo_urls) desc, g.id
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

revoke all on function private.leftover_guest_kept(private.guest_photo_moves) from public, anon, authenticated, service_role;

-- To undo: first make sure DELETE_LEFTOVER_GUESTS isn't "on", because the earlier
-- rule can delete a change that is only on a phone. Then run the part of
-- 20270114_leftover_guests.sql that creates private.leftover_guest_kept again.
-- Running that whole file again does the same, also when no undo was meant.
