-- Issue #593, step 1 of 2 (docs/SECURITY_AUDIT.md, finding 6).
--
-- Adds what the app needs before profiles become owner-only in step 2
-- (20261227_profiles_owner_only.sql), and limits friend lookups. Apply it as
-- soon as it is approved: builds already on phones keep working, and so does a
-- new build that arrives before it.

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

-- Only the function below reads or writes this table.
alter table public.friend_lookups enable row level security;
revoke all on public.friend_lookups from anon, authenticated;

-- 3. The lookup. Same name and argument, so builds already on phones use it
--    too; they never needed the email it no longer returns. The return type
--    changes, so it is dropped and made again.
--
--    20 lookups per account in any 24 hours, found or not. Past that it
--    answers HTTP 429 (PostgREST reads the status from the error code), which
--    src/lib/friendsDb.ts turns into the message people see. Refused lookups
--    are not counted, so waiting always works. Guests can't send friend
--    requests (friendships_insert_not_guest), so they can't look anyone up.

drop function if exists public.find_profile_by_email(text);
drop function if exists private.find_profile_by_email(text);

create function public.find_profile_by_email(lookup_email text)
returns table (id uuid, display_name text, avatar_url text)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  wanted text := lower(btrim(coalesce(lookup_email, '')));
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in required.' using errcode = 'insufficient_privilege';
  end if;
  if wanted = '' then
    return;
  end if;

  -- One at a time per account, so a burst can't get past the count.
  perform pg_advisory_xact_lock(hashtextextended('friend_lookups:' || uid::text, 0));

  delete from public.friend_lookups l
  where l.user_id = uid and l.created_at <= now() - interval '24 hours';

  if (select count(*) from public.friend_lookups l where l.user_id = uid) >= 20 then
    raise exception 'Too many tries. Try again tomorrow.' using errcode = 'PT429';
  end if;

  insert into public.friend_lookups (user_id) values (uid);

  return query
    select p.id, p.display_name, p.avatar_url
    from public.profiles p
    where lower(p.email) = wanted
      and p.id <> uid
      and not private.users_are_blocked(uid, p.id)
    limit 1;
end;
$$;

revoke all on function public.find_profile_by_email(text) from public, anon;
grant execute on function public.find_profile_by_email(text) to authenticated, service_role;

notify pgrst, 'reload schema';
