-- Issue #947: when someone brings their guest wines into an account, the photo
-- files left in the guest's folder are removed once nothing needs them.
--
-- Needs Matt's OK in chat before it is applied. Apply it before deploying
-- delete-account and clean-scan-uploads from the same change. It depends on no
-- migration still waiting, and every app build and function works with or
-- without it. It can be run twice.
--
-- How a move is recorded, by both accounts:
--   1. The guest's app asks for a ticket: 64 random hex characters, good once and
--      for 90 days. Only its hash is stored. It signs nobody in.
--   2. Once another account has taken the wines, that account hands the ticket in.
--   3. When its own copies of the photos are made, the app says so.
-- guest_photo_cleanup, for the server only, then lists which files may go: once
-- the account is deleted, or 7 days after step 3. The 7 days are for another
-- phone of the same account that still has the old addresses.
--
-- A file is listed only if:
--   * the guest is still a guest, and hasn't been used since the ticket came in;
--   * no wine of anyone else names it (an avatar can't: profiles_avatar_url_own_storage);
--   * it is named by a wine of the guest, or is a day old: an upload is saved to
--     its wine a moment later;
--   * its path is exactly <guest id>/<wine id>/<photo id>.jpg.
-- Nothing here deletes a file, a wine or an account. The functions remove the
-- files through the storage API.
--
-- It only adds: one table without client access, one private function and four public ones. No existing
-- table, policy, function, trigger, grant or row changes.
--
-- Check, before and after (read-only). Before: no table, 0 functions. After:
-- table true, rls true, 0 grants, 4 functions, open_to_signed_out 0,
-- open_to_signed_in 3, without_empty_path 0.
--   select to_regclass('private.guest_photo_moves') is not null as table,
--     (select relrowsecurity from pg_class where oid = to_regclass('private.guest_photo_moves')) as rls,
--     (select count(*) from information_schema.role_table_grants where table_schema = 'private'
--       and table_name = 'guest_photo_moves' and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')) as grants,
--     count(*) as functions,
--     count(*) filter (where has_function_privilege('anon', oid, 'execute')) as open_to_signed_out,
--     count(*) filter (where has_function_privilege('authenticated', oid, 'execute')) as open_to_signed_in,
--     count(*) filter (where not prosecdef or proconfig is distinct from array['search_path=""']) as without_empty_path
--   from pg_proc where pronamespace = 'public'::regnamespace and proname in
--     ('request_guest_move_ticket', 'hand_in_guest_move', 'finish_guest_move', 'guest_photo_cleanup');
--
-- Tested in scripts/guest-photo-moves-database.test.ts.

create table if not exists private.guest_photo_moves (
  id bigint generated always as identity primary key,
  -- A guest who is deleted takes their files along, so nothing is left to do.
  guest_id uuid not null references auth.users (id) on delete cascade,
  ticket_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- No reference: the record has to outlast the account.
  account_id uuid,
  handed_in_at timestamptz,
  copied_at timestamptz,
  checked_at timestamptz,
  check ((account_id is null) = (handed_in_at is null)),
  check (account_id is distinct from guest_id)
);
create index if not exists guest_photo_moves_guest_idx on private.guest_photo_moves (guest_id);
create index if not exists guest_photo_moves_account_idx on private.guest_photo_moves (account_id) where account_id is not null;

alter table private.guest_photo_moves enable row level security;
revoke all on private.guest_photo_moves from public, anon, authenticated, service_role;

-- `for_guest` and `for_account` below say who the app thinks is signed in. Null:
-- it is someone else by now, so nothing happened.
create or replace function public.request_guest_move_ticket(for_guest uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Two random UUIDs: 244 random bits.
  ticket constant text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if for_guest is null or for_guest is distinct from auth.uid()
     or not exists (select 1 from auth.users u where u.id = for_guest and u.is_anonymous) then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('guest_photo_moves:' || for_guest, 0));
  -- A guest who asks is in use, so an earlier hand-in no longer counts and goes.
  -- Of the unused tickets the last two stay: the answer with the newest can get lost.
  delete from private.guest_photo_moves m
  where m.guest_id = for_guest
    and (m.expires_at <= now() or m.id not in (
      select newest.id from private.guest_photo_moves newest
      where newest.guest_id = for_guest and newest.account_id is null
      order by newest.id desc limit 2
    ));
  insert into private.guest_photo_moves (guest_id, ticket_hash, expires_at)
  values (for_guest, sha256(convert_to(ticket, 'UTF8')), now() + interval '90 days');
  return ticket;
end;
$$;

-- True: recorded, now or by an earlier try whose answer got lost. False: this
-- ticket is no use (unknown, expired, used by someone else, or the guest saved
-- their account).
create or replace function public.hand_in_guest_move(for_account uuid, ticket text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  hash constant bytea := sha256(convert_to(coalesce(ticket, ''), 'UTF8'));
  guest uuid;
begin
  if for_account is null or for_account is distinct from auth.uid() then
    return null;
  end if;

  select m.guest_id into guest from private.guest_photo_moves m where m.ticket_hash = hash;
  if guest is null then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('guest_photo_moves:' || guest, 0));

  if exists (select 1 from private.guest_photo_moves m where m.ticket_hash = hash and m.account_id = for_account) then
    return true;
  end if;

  update private.guest_photo_moves m
  set account_id = for_account, handed_in_at = now()
  where m.ticket_hash = hash
    and m.account_id is null
    and m.expires_at > now()
    and m.guest_id <> for_account
    and exists (select 1 from auth.users u where u.id = m.guest_id and u.is_anonymous);
  if not found then
    return false;
  end if;

  -- One move for each guest.
  delete from private.guest_photo_moves m where m.guest_id = guest and m.ticket_hash <> hash;
  -- That guest had taken in another guest's wines before: those moved on too.
  update private.guest_photo_moves m set account_id = for_account
  where m.account_id = guest and m.guest_id <> for_account;
  return true;
end;
$$;

-- The account has its own copy of every photo it took from that guest.
create or replace function public.finish_guest_move(for_account uuid, ticket text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if for_account is null or for_account is distinct from auth.uid() then
    return null;
  end if;
  update private.guest_photo_moves m
  set copied_at = coalesce(m.copied_at, now())
  where m.ticket_hash = sha256(convert_to(coalesce(ticket, ''), 'UTF8')) and m.account_id = for_account;
  return found;
end;
$$;

-- Still a guest, and not used since: no new or renewed sign-in, no new photo.
-- Only guest_photo_cleanup calls it, with its owner's rights.
create or replace function private.guest_left_behind(guest uuid, since timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = guest and u.is_anonymous)
    and not exists (
      select 1 from auth.sessions s
      where s.user_id = guest and greatest(s.created_at, s.refreshed_at at time zone 'UTC') > since
    )
    -- Paths compare as bytes, as the storage index has them: '0' comes right after '/'.
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'wine-photos'
        and o.name collate "C" > guest || '/' and o.name collate "C" < guest || '0'
        and greatest(o.created_at, o.updated_at) > since
    );
$$;

-- For delete-account (one account) and the daily clean-scan-uploads (all).
-- Looks at 50 moves a call, the one it looked at longest ago first, and returns
--   files: up to `max_files` paths in wine-photos that may be removed now
--   moves: how many it looked at
--   kept: guests who were saved or used again. Their files stay, and their move is forgotten.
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
    order by m.checked_at nulls first, m.id
    limit 50
    for update skip locked
  ) due;
  looked_at := coalesce(array_length(batch, 1), 0);

  delete from private.guest_photo_moves m
  where m.id = any (batch) and not private.guest_left_behind(m.guest_id, m.handed_in_at);
  get diagnostics kept = row_count;

  -- Nothing left of that guest's photos: done.
  delete from private.guest_photo_moves m
  where m.id = any (batch)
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

revoke all on function private.guest_left_behind(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.request_guest_move_ticket(uuid) from public, anon, authenticated, service_role;
revoke all on function public.hand_in_guest_move(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.finish_guest_move(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.guest_photo_cleanup(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.request_guest_move_ticket(uuid) to authenticated;
grant execute on function public.hand_in_guest_move(uuid, text) to authenticated;
grant execute on function public.finish_guest_move(uuid, text) to authenticated;
grant execute on function public.guest_photo_cleanup(uuid, integer) to service_role;

-- To undo (photo files already removed don't come back; the app and the functions
-- go on without these, as before):
--   drop function if exists public.guest_photo_cleanup(uuid, integer);
--   drop function if exists private.guest_left_behind(uuid, timestamptz);
--   drop function if exists public.finish_guest_move(uuid, text);
--   drop function if exists public.hand_in_guest_move(uuid, text);
--   drop function if exists public.request_guest_move_ticket(uuid);
--   drop table if exists private.guest_photo_moves;
