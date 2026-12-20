-- Issue #375: register_my_device failed on every call.
--
-- Its parameter is named device_id, the same as the profile_devices.device_id
-- column, so `on conflict (device_id, user_id)` raised
--   column reference "device_id" is ambiguous
-- and the client got a 400 on every signed-in load. Only the sign-up trigger
-- (private.handle_new_user, which uses a variable named raw_device) recorded
-- devices, so the referral device check never saw existing users' devices.
--
-- Fix: name the conflict target by its constraint (profile_devices_pkey is the
-- primary key on (device_id, user_id)), which leaves no column reference to
-- resolve. The signature stays register_my_device(device_id text): shipped
-- builds call it with { device_id } (src/lib/referrals.ts), so the argument
-- name must not change. Body, errors and security settings are otherwise as
-- in 20261123_referrals.sql.
--
-- create or replace keeps the existing grants; they are restated so the
-- function stays authenticated-only whatever the default privileges are
-- (20261211_security_hardening.sql).

create or replace function public.register_my_device(device_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  cleaned text := lower(btrim(coalesce(device_id, '')));
begin
  if uid is null then
    raise exception 'Sign in required.';
  end if;
  if not private.referral_device_ok(cleaned) then
    raise exception 'Invalid device.';
  end if;

  perform set_config('decanti.profile_guard', 'off', true);

  insert into public.profile_devices (device_id, user_id)
  values (cleaned, uid)
  on conflict on constraint profile_devices_pkey do nothing;

  update public.profiles
  set signup_device_id = cleaned
  where id = uid
    and signup_device_id is null;
end;
$$;

revoke execute on function public.register_my_device(text) from anon, public;
grant execute on function public.register_my_device(text) to authenticated;
