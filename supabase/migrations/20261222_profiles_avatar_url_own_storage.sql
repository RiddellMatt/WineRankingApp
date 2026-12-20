-- Issue #366: limit profiles.avatar_url to our own Supabase storage.
--
-- Any signed-in user could set avatar_url to any URL, and other people's apps
-- load it (friend lists, profiles, share cards): a tracking pixel or an image
-- that never went through our storage. Now the column must be null or the
-- public URL of the row owner's own file in the avatars bucket, exactly as
-- uploadAvatar (src/lib/profileDb.ts) writes it:
--   https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars/<id>/avatar.<ext>?v=<digits>
-- Storage policies only let a user write inside their own <uid>/ folder, so
-- such a URL can only point at a file that user uploaded.
--
-- A CHECK constraint rather than a trigger: it binds every writer, including
-- the security-definer auth triggers and the service role, and has no bypass
-- flag. The project ref is pinned on purpose (a generic *.supabase.co would let
-- anyone host a pixel on their own project), so on a branch or staging
-- database with a different ref, uploaded photos will be rejected there.
--
-- Because the constraint also applies inside the auth triggers, the same
-- migration stops them copying avatar_url / picture from raw_user_meta_data.
-- That metadata is user-writable (auth.updateUser({ data })) and Google's
-- picture is an lh3.googleusercontent.com URL: copying it would now raise
-- 23514 and fail the sign-up or sign-in. New profiles start with no photo
-- (initials) until the user uploads one.
--
-- Existing rows: checked read-only on production on 2026-12-20, 18 profiles,
-- 16 null, 2 conforming, 0 non-conforming, so no row changes. The constraint
-- is added NOT VALID and then validated here, so a stray row added since then
-- fails the migration loudly instead of being skipped. Re-count before
-- applying:
--   select count(*) from public.profiles
--   where avatar_url is not null
--     and avatar_url !~ ('^https://wqkllahjpusemdpznxfb\.supabase\.co/storage/v1/object/public/avatars/'
--       || id::text || '/avatar\.(jpe?g|png|webp|gif|heic|heif)(\?v=[0-9]+)?$');
--
-- Rollback: alter table public.profiles drop constraint profiles_avatar_url_own_storage;
-- and restore private.handle_new_user from 20261123_referrals.sql and
-- private.sync_profile_from_auth_user from 20261210_guest_accounts.sql.

-- Same body as production (20261123_referrals.sql) without meta_avatar: the
-- insert no longer sets avatar_url, so it starts null.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), '')
  );
  email_name text := nullif(split_part(coalesce(new.email, ''), '@', 1), '');
  raw_code text := private.normalize_referral_code(new.raw_user_meta_data->>'referral_code');
  raw_device text := lower(btrim(coalesce(new.raw_user_meta_data->>'device_id', '')));
  referrer uuid;
begin
  if raw_code is not null and length(raw_code) between 6 and 12 then
    select p.id into referrer
    from public.profiles p
    where p.referral_code = raw_code
    limit 1;
  end if;

  insert into public.profiles (
    id,
    display_name,
    email,
    referred_by,
    referral_status,
    signup_device_id
  )
  values (
    new.id,
    coalesce(meta_name, email_name, 'Wine lover'),
    coalesce(new.email, ''),
    referrer,
    case when referrer is not null then 'pending' else null end,
    case when private.referral_device_ok(raw_device) then raw_device else null end
  );

  if private.referral_device_ok(raw_device) then
    insert into public.profile_devices (device_id, user_id)
    values (raw_device, new.id)
    on conflict (device_id, user_id) do nothing;
  end if;

  return new;
end;
$$;

-- Same body as production (20261210_guest_accounts.sql) without meta_avatar:
-- it keeps email and the placeholder name in step and leaves avatar_url alone.
create or replace function private.sync_profile_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  meta_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), '')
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
      end
  where p.id = new.id;

  return new;
end;
$function$;

alter table public.profiles drop constraint if exists profiles_avatar_url_own_storage;

alter table public.profiles add constraint profiles_avatar_url_own_storage
  check (
    avatar_url is null
    or avatar_url ~ ('^https://wqkllahjpusemdpznxfb\.supabase\.co/storage/v1/object/public/avatars/' || id::text || '/avatar\.(jpe?g|png|webp|gif|heic|heif)(\?v=[0-9]+)?$')
  ) not valid;

alter table public.profiles validate constraint profiles_avatar_url_own_storage;
