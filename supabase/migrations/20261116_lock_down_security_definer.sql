-- Applied to production on 2026-11-17 as migration 20261117024038 (lock_down_security_definer).
-- Moves SECURITY DEFINER helpers and trigger functions into a private schema
-- that the API cannot call directly. Later migrations call private.are_friends.

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role, supabase_auth_admin;

alter function public.handle_new_user() set schema private;
alter function public.notify_activity_reaction() set schema private;
alter function public.notify_friend_milestone() set schema private;
alter function public.notify_friendship_event() set schema private;
alter function public.notify_wine_with_friend() set schema private;
alter function public.are_friends(uuid, uuid) set schema private;
alter function public.can_view_profile(uuid, uuid) set schema private;

revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.notify_activity_reaction() from public, anon, authenticated;
revoke all on function private.notify_friend_milestone() from public, anon, authenticated;
revoke all on function private.notify_friendship_event() from public, anon, authenticated;
revoke all on function private.notify_wine_with_friend() from public, anon, authenticated;

grant execute on function private.handle_new_user() to supabase_auth_admin, service_role;
grant execute on function private.notify_activity_reaction() to service_role;
grant execute on function private.notify_friend_milestone() to service_role;
grant execute on function private.notify_friendship_event() to service_role;
grant execute on function private.notify_wine_with_friend() to service_role;

create or replace function private.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and (auth.uid() = a or auth.uid() = b)
    and exists (
      select 1
      from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = a and f.addressee_id = b)
          or (f.requester_id = b and f.addressee_id = a)
        )
    );
$$;

revoke all on function private.are_friends(uuid, uuid) from public, anon;
grant execute on function private.are_friends(uuid, uuid) to authenticated, service_role;

create or replace function private.can_view_profile(viewer uuid, profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and viewer = auth.uid()
    and (
      viewer = profile_id
      or private.are_friends(viewer, profile_id)
      or exists (
        select 1
        from public.friendships f
        where f.status = 'pending'
          and (
            (f.requester_id = viewer and f.addressee_id = profile_id)
            or (f.requester_id = profile_id and f.addressee_id = viewer)
          )
      )
    );
$$;

revoke all on function private.can_view_profile(uuid, uuid) from public, anon;
grant execute on function private.can_view_profile(uuid, uuid) to authenticated, service_role;

create or replace function public.validate_wine_with_friend_ids()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  fid uuid;
  cnt int;
begin
  cnt := coalesce(array_length(NEW.with_friend_ids, 1), 0);
  if cnt > 8 then
    raise exception 'with_friend_ids: at most 8 friends';
  end if;
  if cnt = 0 then
    return NEW;
  end if;
  foreach fid in array NEW.with_friend_ids loop
    if fid is null or fid = NEW.user_id then
      raise exception 'with_friend_ids: invalid friend';
    end if;
    if not private.are_friends(NEW.user_id, fid) then
      raise exception 'with_friend_ids: not friends with %', fid;
    end if;
  end loop;
  return NEW;
end;
$$;

revoke all on function public.validate_wine_with_friend_ids() from public, anon, authenticated;

create or replace function private.find_profile_by_email(lookup_email text)
returns table (id uuid, display_name text, email text, avatar_url text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.display_name, p.email, p.avatar_url
  from public.profiles p
  where auth.uid() is not null
    and nullif(trim(lookup_email), '') is not null
    and lower(p.email) = lower(trim(lookup_email))
    and p.id <> auth.uid()
  limit 1;
$$;

revoke all on function private.find_profile_by_email(text) from public, anon;
grant execute on function private.find_profile_by_email(text) to authenticated, service_role;

create or replace function public.find_profile_by_email(lookup_email text)
returns table (id uuid, display_name text, email text, avatar_url text)
language sql
stable
security invoker
set search_path = public
as $$
  select * from private.find_profile_by_email(lookup_email);
$$;

revoke all on function public.find_profile_by_email(text) from public, anon;
grant execute on function public.find_profile_by_email(text) to authenticated, service_role;

notify pgrst, 'reload schema';
