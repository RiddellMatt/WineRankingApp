-- Every profile save from the app failed in production with
-- "infinite recursion detected in policy for relation profiles" (42P17):
-- the profiles_update policy's WITH CHECK read public.profiles again (to
-- compare is_pro, progress_generation and progress_reset_at with the stored
-- row), which re-entered the same policy. Display names, photos, the ranking
-- choice, taste quiz, push settings, progress resets and share flags all go
-- through it. Issue #363.
--
-- The subqueries were also redundant. The profiles_protect_entitlements
-- trigger (BEFORE UPDATE, private.protect_profile_entitlements) copies is_pro,
-- pro_until, bonus_pro_days, bonus_menu_scans, the referral columns,
-- signup_device_id, qualified_referral_count, progress_generation and
-- progress_reset_at back from the old row on every update by a signed-in
-- user. So the policy only needs to check that the row is the caller's own.

-- Same body as production (20261128_paywall_referral.sql plus the search_path
-- from 20261211_security_hardening.sql) with the four new lines.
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
  new.stripe_customer_id := old.stripe_customer_id;
  new.stripe_subscription_id := old.stripe_subscription_id;
  return new;
end;
$$;

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- private.reset_profile dropped and recreated the old self-referencing policy
-- on every reset, so the next test-account reset would have brought the
-- recursion back. Same function as 20261210_reset_profile_keeps_scan_usage.sql
-- (which matches production), minus that block; it no longer touches the
-- policy at all.

create or replace function private.reset_profile(
  target_email text,
  keep_friends boolean default false
)
returns table (step text, detail text)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid;
  match_count int;
  deleted int;
  tried_count int := 0;
  wishlist_count int := 0;
  next_generation bigint;
  profile_label text;
begin
  if target_email is null or btrim(target_email) = '' then
    raise exception 'Pass the account email.';
  end if;

  alter table public.profiles
    add column if not exists progress_generation bigint not null default 0;

  alter table public.profiles
    add column if not exists progress_reset_at timestamptz;

  select count(*) into match_count
  from auth.users u
  where lower(u.email) = lower(btrim(target_email));

  if match_count > 1 then
    raise exception 'More than one auth user matches %', target_email;
  elsif match_count = 1 then
    select u.id into uid
    from auth.users u
    where lower(u.email) = lower(btrim(target_email));
  else
    select count(*) into match_count
    from public.profiles p
    where lower(p.email) = lower(btrim(target_email));
    if match_count = 0 then
      raise exception 'No auth user or profile matches %', target_email;
    elsif match_count > 1 then
      raise exception 'More than one profile matches %', target_email;
    end if;
    select p.id into uid
    from public.profiles p
    where lower(p.email) = lower(btrim(target_email));
  end if;

  if not exists (select 1 from public.profiles p where p.id = uid) then
    raise exception 'Auth user % has no profiles row', uid;
  end if;

  select p.display_name || ' <' || p.email || '>' into profile_label
  from public.profiles p
  where p.id = uid;

  step := 'profile';
  detail := profile_label;
  return next;

  if to_regclass('public.notifications') is not null then
    delete from public.notifications where recipient_id = uid or actor_id = uid;
    get diagnostics deleted = row_count;
    step := 'notifications';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.activity_reactions') is not null then
    delete from public.activity_reactions where reactor_id = uid or target_user_id = uid;
    get diagnostics deleted = row_count;
    step := 'activity_reactions';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.activity_milestone_reactions') is not null then
    delete from public.activity_milestone_reactions where reactor_id = uid or target_user_id = uid;
    get diagnostics deleted = row_count;
    step := 'activity_milestone_reactions';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.activity_events') is not null then
    delete from public.activity_events where user_id = uid;
    get diagnostics deleted = row_count;
    step := 'activity_events';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.user_badge_tiers') is not null then
    delete from public.user_badge_tiers where user_id = uid;
    get diagnostics deleted = row_count;
    step := 'user_badge_tiers';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.user_journey_completions') is not null then
    delete from public.user_journey_completions where user_id = uid;
    get diagnostics deleted = row_count;
    step := 'user_journey_completions';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.user_reports') is not null then
    delete from public.user_reports where reporter_id = uid;
    get diagnostics deleted = row_count;
    step := 'user_reports';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.wines') is not null then
    select
      count(*) filter (where status = 'tried'),
      count(*) filter (where status is distinct from 'tried')
    into tried_count, wishlist_count
    from public.wines
    where user_id = uid;

    delete from public.wines where user_id = uid;
    get diagnostics deleted = row_count;
    if deleted is distinct from tried_count + wishlist_count then
      raise exception 'Cellar was not fully cleared for %', target_email;
    end if;
  end if;

  step := 'cellar';
  detail := tried_count::text;
  return next;

  step := 'wishlist';
  detail := wishlist_count::text;
  return next;

  if to_regclass('public.menu_scan_usage') is not null then
    select count(*) into deleted from public.menu_scan_usage where user_id = uid;
    step := 'menu_scan_usage';
    detail := 'kept ' || deleted::text;
    return next;
  end if;

  if to_regclass('public.label_scan_usage') is not null then
    select count(*) into deleted from public.label_scan_usage where user_id = uid;
    step := 'label_scan_usage';
    detail := 'kept ' || deleted::text;
    return next;
  end if;

  if to_regclass('public.ai_scan_events') is not null then
    delete from public.ai_scan_events where user_id = uid;
    get diagnostics deleted = row_count;
    step := 'ai_scan_events';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.ai_scan_corrections') is not null then
    delete from public.ai_scan_corrections where user_id = uid;
    get diagnostics deleted = row_count;
    step := 'ai_scan_corrections';
    detail := deleted::text;
    return next;
  end if;

  if not keep_friends and to_regclass('public.friendships') is not null then
    delete from public.friendships where requester_id = uid or addressee_id = uid;
    get diagnostics deleted = row_count;
    step := 'friendships';
    detail := deleted::text;
    return next;
  end if;

  if to_regclass('public.user_blocks') is not null then
    delete from public.user_blocks where blocker_id = uid;
    get diagnostics deleted = row_count;
    step := 'user_blocks';
    detail := deleted::text;
    return next;
  end if;

  step := 'ai-scan-uploads';
  detail := 'skipped';
  return next;

  if to_regclass('public.wines') is not null
     and exists (select 1 from public.wines where user_id = uid) then
    raise exception 'Cellar was not fully cleared for %', target_email;
  end if;

  if to_regclass('public.user_badge_tiers') is not null
     and exists (select 1 from public.user_badge_tiers where user_id = uid) then
    raise exception 'Points were not fully cleared for %', target_email;
  end if;

  if to_regclass('public.user_journey_completions') is not null
     and exists (select 1 from public.user_journey_completions where user_id = uid) then
    raise exception 'Points were not fully cleared for %', target_email;
  end if;

  step := 'points';
  detail := '0';
  return next;

  update public.profiles
  set ranking_preference = null,
      progress_generation = progress_generation + 1,
      progress_reset_at = now()
  where id = uid
  returning progress_generation into next_generation;

  step := 'progress_generation';
  detail := next_generation::text;
  return next;
end
$fn$;

revoke all on function private.reset_profile(text, boolean) from public;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.reset_profile(text, boolean) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.reset_profile(text, boolean) from authenticated';
  end if;
end
$grants$;

comment on function private.reset_profile(text, boolean) is
  'Wipes one profile cellar, wishlist, badges, journeys, and points. Keeps scan usage, so free AI scans are not refilled. Callable from the SQL editor, not from anon or authenticated.';
