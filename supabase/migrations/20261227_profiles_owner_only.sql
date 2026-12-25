-- Issue #593, step 2 of 2 (docs/SECURITY_AUDIT.md, finding 6).
--
-- DO NOT apply this together with step 1. It waits until the build that reads
-- friends through friend_profiles() and adds them through the find-friend edge
-- function is the oldest one in use: after this an older build shows friends
-- without names and an empty friend feed, and can't add anyone by email. Its own
-- account, cellar, scans and purchases keep working.
--
-- A profile row is readable only by its owner. Friends and pending requests
-- get their fields from friend_profiles() instead, and an account is found by
-- email only through find-friend, which counts every try first.

do $$
begin
  if to_regprocedure('public.friend_profiles(uuid[])') is null
    or to_regprocedure('public.count_friend_lookup(uuid)') is null then
    raise exception 'Apply 20261226_friend_profiles_and_lookup_limit.sql first.';
  end if;
end;
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

revoke all on function public.find_profile_by_email(text) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- To undo, if an older build turns out to be in use:
--   drop policy profiles_select on public.profiles;
--   create policy profiles_select on public.profiles for select to authenticated
--     using (private.can_view_profile((select auth.uid()), id));
--   grant execute on function public.find_profile_by_email(text) to authenticated;
--   notify pgrst, 'reload schema';
