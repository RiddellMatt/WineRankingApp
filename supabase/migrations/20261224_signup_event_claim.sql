-- Issue #396: record `signed_up` exactly once per account.
--
-- `signed_up` (app_env = release) is the 500-new-users target. The app used to
-- decide "new account" from the phone's clock (created under 10 minutes ago)
-- and a per-device flag, so a second device double-counted, a fast clock or a
-- late first session (confirmation link opened after 10 minutes) lost the
-- user, and signing out and back in sent nothing.
--
-- Now the app asks the server once per account: claim_signup_event() marks
-- profiles.signup_event_sent_at and returns true to exactly one caller. The
-- client still sends the event, so app_env, method, referred and the PostHog
-- person stay as they were.
--
-- 1. The flag. Every existing profile is backfilled, so no existing account
--    ever sends `signed_up` again; a profile created after this starts null
--    (private.handle_new_user does not set it).

alter table public.profiles
  add column if not exists signup_event_sent_at timestamptz;

update public.profiles
set signup_event_sent_at = coalesce(created_at, now())
where signup_event_sent_at is null;

-- 2. The app cannot write the flag through a normal profile update. Same body
--    as 20261220_profiles_update_no_recursion.sql plus the last locked line.

create or replace function private.protect_profile_entitlements()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('decanti.profile_guard', true) = 'off' then
    return new;
  end if;
  if auth.uid() is null then
    return new;
  end if;

  new.is_pro := old.is_pro;
  new.pro_until := old.pro_until;
  new.bonus_pro_days := old.bonus_pro_days;
  new.bonus_menu_scans := old.bonus_menu_scans;
  new.referral_rewarded_at := old.referral_rewarded_at;
  new.referral_code := old.referral_code;
  new.referred_by := old.referred_by;
  new.referral_status := old.referral_status;
  new.signup_device_id := old.signup_device_id;
  new.qualified_referral_count := old.qualified_referral_count;
  new.progress_generation := old.progress_generation;
  new.progress_reset_at := old.progress_reset_at;
  new.created_at := old.created_at;
  new.email := old.email;
  new.signup_event_sent_at := old.signup_event_sent_at;
  return new;
end;
$$;

-- 3. The claim.
--
--    true:  this caller sends `signed_up`. Only for the first claim, and only
--           while the account is under 7 days old by the server's clock.
--    false: already claimed, or the account is older than 7 days (an account
--           made on an older build after this migration, which sent its own
--           `signed_up` under the 10-minute rule). The flag is set either way.
--    null:  no profile row yet; the app treats it as a failure and retries on
--           its next session.
--
--    Two concurrent calls: the second waits on the first's row lock, then
--    re-reads the row, finds the flag set and updates nothing (false).

create or replace function public.claim_signup_event()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  is_recent boolean;
begin
  if uid is null then
    raise exception 'Sign in required.';
  end if;

  select u.created_at > now() - interval '7 days'
  into is_recent
  from auth.users u
  where u.id = uid;

  perform set_config('decanti.profile_guard', 'off', true);

  update public.profiles
  set signup_event_sent_at = now()
  where id = uid
    and signup_event_sent_at is null;

  if found then
    return coalesce(is_recent, false);
  end if;

  if exists (select 1 from public.profiles where id = uid) then
    return false;
  end if;
  return null;
end;
$$;

revoke execute on function public.claim_signup_event() from anon, public;
grant execute on function public.claim_signup_event() to authenticated;
