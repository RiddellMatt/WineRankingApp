-- Issue #593, step 2 of 2 (docs/SECURITY_AUDIT.md, finding 6).
--
-- DO NOT apply this together with step 1. It waits until the build that reads
-- friends through friend_profiles() is the oldest one in use: an older build
-- shows friends without names and an empty friend feed after this. Its own
-- account, cellar, scans and purchases keep working.
--
-- A profile row is readable only by its owner. Friends and pending requests
-- get their fields from friend_profiles() instead.

do $$
begin
  if to_regprocedure('public.friend_profiles(uuid[])') is null then
    raise exception 'Apply 20261226_friend_profiles_and_lookup_limit.sql first.';
  end if;
end;
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

-- To undo, if an older build turns out to be in use:
--   drop policy profiles_select on public.profiles;
--   create policy profiles_select on public.profiles for select to authenticated
--     using (private.can_view_profile((select auth.uid()), id));
