-- Guest accounts (Supabase anonymous sign-ins).
-- A guest is a normal authenticated user whose JWT carries is_anonymous = true.
-- Guests can keep a cellar and scan, but cannot add friends, and their referral
-- does not qualify until they save the account. Saving links an email, Apple or
-- Google identity to the same user id, so nothing has to be moved.

create or replace function private.user_is_anonymous(target uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select u.is_anonymous from auth.users u where u.id = target), false);
$$;

-- No friend requests from guests. Restrictive, so it narrows the existing policy.
drop policy if exists friendships_insert_not_guest on public.friendships;
create policy friendships_insert_not_guest on public.friendships
  as restrictive
  for insert to authenticated
  with check (coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false);

-- Referral rewards wait until the guest saves the account.
create or replace function private.qualify_referral_from_wine()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.user_id is null then
    return new;
  end if;
  if new.status is distinct from 'tried' or coalesce(new.rating, 0) <= 0 then
    return new;
  end if;
  if private.user_is_anonymous(new.user_id) then
    return new;
  end if;
  perform private.apply_referral_qualification(new.user_id);
  return new;
end;
$function$;

create or replace function public.retry_referral_qualification()
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in required.';
  end if;
  if private.user_is_anonymous(uid) then
    return 'waiting_for_account';
  end if;
  return private.apply_referral_qualification(uid);
end;
$function$;

-- When a guest saves the account (or anyone changes email), keep the profile's
-- email in step so friends can find them, and replace the placeholder name.
create or replace function private.sync_profile_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  meta_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), '')
  );
  meta_avatar text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'avatar_url'), ''),
    nullif(trim(new.raw_user_meta_data->>'picture'), '')
  );
  email_name text := nullif(split_part(coalesce(new.email, ''), '@', 1), '');
begin
  if new.email is not distinct from old.email
    and new.is_anonymous is not distinct from old.is_anonymous
    and new.raw_user_meta_data is not distinct from old.raw_user_meta_data then
    return new;
  end if;

  update public.profiles p
  set email = coalesce(new.email, p.email, ''),
      display_name = case
        when p.display_name = 'Wine lover' then coalesce(meta_name, email_name, p.display_name)
        else p.display_name
      end,
      avatar_url = coalesce(p.avatar_url, meta_avatar)
  where p.id = new.id;

  return new;
end;
$function$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email, is_anonymous, raw_user_meta_data on auth.users
  for each row execute function private.sync_profile_from_auth_user();
