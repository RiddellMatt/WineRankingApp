-- Issue #593, step 1 of 2 (docs/SECURITY_AUDIT.md, finding 6).
--
-- Adds what the app needs before profiles become owner-only in step 2
-- (20261227_profiles_owner_only.sql), and limits friend lookups. Apply it as
-- soon as it is approved: builds already on phones keep working. The find-friend
-- edge function needs it, so it goes in before that function is deployed.
-- Don't run it again after step 2.

-- 1. The profile fields other people may see. Everyone the caller may view
--    (private.can_view_profile: themselves, accepted friends, and pending
--    requests either way, never across a block) gets id, name and photo. The
--    taste quiz result is on a friend's cellar page, so only accepted friends
--    get it; for a pending request it is null.
--
--    A new field for friends goes here, and is shared with everyone above.

create or replace function public.friend_profiles(ids uuid[])
returns table (id uuid, display_name text, avatar_url text, taste_prior jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.display_name,
    p.avatar_url,
    case
      when p.id = auth.uid() or private.are_friends(auth.uid(), p.id) then p.taste_prior
    end
  from public.profiles p
  where p.id = any(ids)
    and private.can_view_profile(auth.uid(), p.id);
$$;

revoke all on function public.friend_profiles(uuid[]) from public, anon;
grant execute on function public.friend_profiles(uuid[]) to authenticated, service_role;

-- 2. Friend lookups, counted per account like pro_code_attempts. Only the time
--    is kept, never the address that was looked up, and rows older than the
--    24 hours that count are removed on the account's next lookup.

create table if not exists public.friend_lookups (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists friend_lookups_user_created_idx
  on public.friend_lookups (user_id, created_at);

-- Only the functions below read or write this table.
alter table public.friend_lookups enable row level security;
revoke all on public.friend_lookups from anon, authenticated;

-- 3. The two halves of a lookup, for the find-friend edge function only
--    (supabase/functions/_shared/friendLookup.ts). It calls the first, and only
--    when that has answered true does it call the second: two requests, so the
--    try is saved before there is an answer.
--
--    20 tries per account in any 24 hours, found or not. False past that, and
--    a refused try is not counted, so waiting always works.

create or replace function public.count_friend_lookup(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  -- One at a time per account, so a burst can't get past the count.
  perform pg_advisory_xact_lock(hashtextextended('friend_lookups:' || p_user::text, 0));

  delete from public.friend_lookups l
  where l.user_id = p_user and l.created_at <= now() - interval '24 hours';

  if (select count(*) from public.friend_lookups l where l.user_id = p_user) >= 20 then
    return false;
  end if;

  insert into public.friend_lookups (user_id) values (p_user);
  return true;
end;
$$;

-- The block check reads the table itself: private.users_are_blocked answers
-- only for the signed-in caller, and the edge function isn't one.
create or replace function public.friend_lookup_result(p_user uuid, p_email text)
returns table (id uuid, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where lower(p.email) = lower(btrim(p_email))
    and btrim(p_email) <> ''
    and p.id <> p_user
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = p_user and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = p_user)
    )
  limit 1;
$$;

revoke all on function public.count_friend_lookup(uuid) from public, anon, authenticated;
revoke all on function public.friend_lookup_result(uuid, text) from public, anon, authenticated;
grant execute on function public.count_friend_lookup(uuid) to service_role;
grant execute on function public.friend_lookup_result(uuid, text) to service_role;

-- 4. The lookup builds already on phones call. Same name and argument, only the
--    fields the app shows in the answer, and the same 20 tries.
--    Past those it answers HTTP 429 (PostgREST reads the status from the error
--    code). Newer builds use find-friend, and step 2 closes this one. The return
--    type changes, so it is dropped and made again. Guests can't send friend
--    requests (friendships_insert_not_guest), so they can't look anyone up either.

drop function if exists public.find_profile_by_email(text);
drop function if exists private.find_profile_by_email(text);

create function public.find_profile_by_email(lookup_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in required.' using errcode = 'insufficient_privilege';
  end if;
  if btrim(coalesce(lookup_email, '')) = '' then
    return '[]';
  end if;
  if not public.count_friend_lookup(uid) then
    raise exception 'Too many tries. Try again tomorrow.' using errcode = 'PT429';
  end if;
  return coalesce((select jsonb_agg(r) from public.friend_lookup_result(uid, lookup_email) r), '[]');
end;
$$;

revoke all on function public.find_profile_by_email(text) from public, anon;
grant execute on function public.find_profile_by_email(text) to authenticated, service_role;

notify pgrst, 'reload schema';

-- To undo (step 2 first, if it is in: its undo is at the end of its file).
-- Remove the limit and put the lookup back as 20261118_user_blocks_and_reports.sql
-- left it. friend_profiles() stays: the app uses it.
-- Builds that use find-friend can't add anyone by email after this.
--   drop function public.find_profile_by_email(text);
--   drop function public.count_friend_lookup(uuid);
--   drop function public.friend_lookup_result(uuid, text);
--   drop table public.friend_lookups;
--   create function private.find_profile_by_email(lookup_email text)
--   returns table (id uuid, display_name text, email text, avatar_url text)
--   language sql stable security definer set search_path = public
--   as $$
--     select p.id, p.display_name, p.email, p.avatar_url
--     from public.profiles p
--     where auth.uid() is not null
--       and nullif(trim(lookup_email), '') is not null
--       and lower(p.email) = lower(trim(lookup_email))
--       and p.id <> auth.uid()
--       and not private.users_are_blocked(auth.uid(), p.id)
--     limit 1;
--   $$;
--   revoke all on function private.find_profile_by_email(text) from public, anon;
--   grant execute on function private.find_profile_by_email(text) to authenticated, service_role;
--   create function public.find_profile_by_email(lookup_email text)
--   returns table (id uuid, display_name text, email text, avatar_url text)
--   language sql stable security invoker set search_path = public
--   as $$ select * from private.find_profile_by_email(lookup_email); $$;
--   revoke all on function public.find_profile_by_email(text) from public, anon;
--   grant execute on function public.find_profile_by_email(text) to authenticated, service_role;
--   notify pgrst, 'reload schema';
