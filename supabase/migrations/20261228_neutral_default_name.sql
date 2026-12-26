-- Issue #610: an account created without a name is called "Wine lover".
--
-- Needs Matt's OK in chat before it is applied. Independent of 20261226 and
-- 20261227, and safe before or after any app build: installed builds already
-- know "Wine lover" as the name guests get.
--
-- Only the two functions that name a new profile change. A name the person
-- typed, or one Apple or Google sends, is still used, and still replaces
-- "Wine lover" when it arrives later. Without one, "Wine lover" stays.
--
-- No existing profile changes: this file has no update, and neither function
-- runs until an account is created or changed. Changing the profiles that still
-- have the old default is a separate step, once, with Matt in chat.
--
-- Before applying, check that production still has the bodies this replaces
-- (20261222_profiles_avatar_url_own_storage.sql):
--   select pg_get_functiondef('private.handle_new_user'::regproc),
--          pg_get_functiondef('private.sync_profile_from_auth_user'::regproc);
--
-- Tested in scripts/neutral-default-name.test.ts.

-- Same body as 20261222 except for the name.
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
    coalesce(meta_name, 'Wine lover'),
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

-- Same body as 20261222 except for the name.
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
begin
  if new.email is not distinct from old.email
    and new.is_anonymous is not distinct from old.is_anonymous
    and new.raw_user_meta_data is not distinct from old.raw_user_meta_data then
    return new;
  end if;

  update public.profiles p
  set email = coalesce(new.email, p.email, ''),
      display_name = case
        when p.display_name = 'Wine lover' then coalesce(meta_name, p.display_name)
        else p.display_name
      end
  where p.id = new.id;

  return new;
end;
$function$;

-- To undo: run the two "create or replace function" statements in
-- 20261222_profiles_avatar_url_own_storage.sql again.
