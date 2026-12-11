-- Security hardening from the Dec 11 backend check.

-- 1. Friend requests: only the person who received a request can answer it.
-- Before this, friendships_update let the sender set their own request to
-- 'accepted', which made them a friend without consent and let them read
-- the other person's cellar, activity and profile.
create or replace function private.guard_friendship_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Only guard direct client writes. Server functions (referral rewards,
  -- service role) run as their owner and are trusted.
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.requester_id is distinct from old.requester_id
     or new.addressee_id is distinct from old.addressee_id then
    raise exception 'A friend request can''t be moved to someone else.'
      using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status then
    if auth.uid() is distinct from old.addressee_id then
      raise exception 'Only the person who received this request can answer it.'
        using errcode = 'check_violation';
    end if;
    if old.status <> 'pending' or new.status not in ('accepted', 'declined') then
      raise exception 'This request has already been answered.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists friendships_guard_update on public.friendships;
create trigger friendships_guard_update
  before update on public.friendships
  for each row execute function private.guard_friendship_update();

-- 2. Storage: people can list only their own folders. Photos and avatars are
-- still served by their public URLs, so friends' photos keep working, but
-- nobody can list every user's folder any more.
drop policy if exists wine_photos_select on storage.objects;
create policy wine_photos_select on storage.objects
  for select using (
    bucket_id = 'wine-photos'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects
  for select using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects
  for update using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (auth.uid())::text
  ) with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

-- 3. Signed-out callers don't need these RPCs (each already requires sign-in).
revoke execute on function public.attach_referral_code(text) from anon, public;
revoke execute on function public.list_my_blocks() from anon, public;
revoke execute on function public.register_my_device(text) from anon, public;
revoke execute on function public.retry_referral_qualification() from anon, public;
revoke execute on function public.tagged_friend_names(uuid[]) from anon, public;
grant execute on function public.attach_referral_code(text) to authenticated;
grant execute on function public.list_my_blocks() to authenticated;
grant execute on function public.register_my_device(text) to authenticated;
grant execute on function public.retry_referral_qualification() to authenticated;
grant execute on function public.tagged_friend_names(uuid[]) to authenticated;

-- 4. Pin search_path on the functions the advisor flagged.
alter function private.protect_profile_entitlements() set search_path = public;
alter function private.assign_referral_code() set search_path = public;
alter function private.normalize_referral_code(text) set search_path = public;
alter function private.referral_device_ok(text) set search_path = public;
