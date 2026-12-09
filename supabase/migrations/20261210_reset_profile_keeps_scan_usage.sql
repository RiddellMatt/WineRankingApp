-- A profile reset no longer clears scan usage.
--
-- Free accounts get 5 AI scans for the life of the account, counted from
-- label_scan_usage and menu_scan_usage. Clearing those rows on a reset handed
-- the account a fresh 5. The reset now keeps them and reports how many it kept.
-- Everything else private.reset_profile does is unchanged.
--
-- To give a test account its free scans back on purpose, run:
--   delete from public.label_scan_usage where user_id = '<uuid>';
--   delete from public.menu_scan_usage where user_id = '<uuid>';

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

  drop policy if exists profiles_update on public.profiles;
  create policy profiles_update on public.profiles
    for update to authenticated
    using (auth.uid() = id)
    with check (
      auth.uid() = id
      and is_pro is not distinct from (
        select p.is_pro from public.profiles p where p.id = auth.uid()
      )
      and progress_generation is not distinct from (
        select p.progress_generation from public.profiles p where p.id = auth.uid()
      )
      and progress_reset_at is not distinct from (
        select p.progress_reset_at from public.profiles p where p.id = auth.uid()
      )
    );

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
