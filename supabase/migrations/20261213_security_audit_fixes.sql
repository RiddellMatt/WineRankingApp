-- Fixes from the Dec 13 security audit (docs/SECURITY_AUDIT.md).
-- Safe to run more than once.

-- 1. Milestone events: the server decides what a badge or journey event says.
--
-- Before this, the app chose event_type and the whole payload. The
-- notify_friend_milestone trigger copies the payload into a notification for
-- every friend, and the push text is built from payload.badge_title and
-- badge_icon. A script could push any text to all its friends, skip the
-- blocked-phrase filter, and claim badges it never earned, as often as it
-- liked.
--
-- Now an event is accepted only for a badge tier or journey the account has
-- actually saved, its title and icon come from the catalogs below, and the
-- same milestone is recorded once (a progress reset deletes events, so it can
-- be earned again after one).
--
-- Keep these catalogs in step with BADGE_DEFINITIONS in src/lib/badges.ts and
-- JOURNEY_DEFINITIONS in src/lib/journeys.ts. scripts/activity-event-guard.test.ts
-- fails when they drift.

create or replace function private.badge_catalog_entry(badge_id text)
returns table (title text, icon text)
language sql
immutable
set search_path = public
as $$
  select c.title, c.icon
  from (values
    ('first_pour', 'First Pour', '🍷'),
    ('explorer', 'Globetrotter', '🌍'),
    ('curator', 'Curator', '📋'),
    ('traveler', 'Traveler', '✈️'),
    ('social', 'Social', '👥'),
    ('pathfinder', 'Pathfinder', '🧭'),
    ('host', 'Host', '🥂')
  ) as c(id, title, icon)
  where c.id = badge_id;
$$;

create or replace function private.journey_catalog_entry(journey_id text)
returns table (title text, icon text)
language sql
immutable
set search_path = public
as $$
  select c.title, c.icon
  from (values
    ('tuscany', 'Tuscan Trail', '🌄'),
    ('burgundy', 'Burgundy Bound', '🍇'),
    ('rioja', 'Rioja Ramble', '🏰'),
    ('piedmont', 'Piedmont Pass', '🏔️'),
    ('marlborough', 'Marlborough Miles', '🥝'),
    ('napa', 'Napa Cruise', '🚗'),
    ('champagne', 'Champagne Chase', '🥂'),
    ('douro', 'Douro Drift', '🌊'),
    ('mosel', 'Mosel March', '🏞️'),
    ('barossa', 'Barossa Beat', '🦘'),
    ('pinot-noir', 'Pinot Noir Path', '🍇'),
    ('cabernet', 'Cabernet Circuit', '🍇'),
    ('riesling', 'Riesling Run', '🍇'),
    ('chardonnay', 'Chardonnay Circle', '🍇')
  ) as c(id, title, icon)
  where c.id = journey_id;
$$;

-- Runs as the caller (not security definer), so current_user tells a direct
-- client write ('authenticated') from a trusted server one, and RLS limits
-- the lookups below to the caller's own rows.
create or replace function private.guard_activity_event()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  item_id text;
  item_title text;
  item_icon text;
  tier text;
  wanted_rank integer;
  previous_tier text;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if new.user_id is distinct from auth.uid() then
    raise exception 'Milestones can only be recorded for your own account.'
      using errcode = 'check_violation';
  end if;

  -- The feed is ordered by this; don't let the app backdate or pin events.
  new.created_at := now();

  if new.event_type = 'badge_unlock' then
    item_id := new.payload->>'badge_id';
    select c.title, c.icon into item_title, item_icon
    from private.badge_catalog_entry(item_id) c;
    if item_title is null then
      raise exception 'Unknown badge.' using errcode = 'check_violation';
    end if;

    tier := new.payload->>'tier';
    wanted_rank := private.badge_tier_rank(tier);
    if wanted_rank = 0 then
      raise exception 'Unknown badge tier.' using errcode = 'check_violation';
    end if;

    -- user_badge_tiers is saved before the event and has its own check that
    -- the tier is earned (reject_restored_badge_tier).
    if not exists (
      select 1 from public.user_badge_tiers t
      where t.user_id = new.user_id
        and t.badge_id = item_id
        and greatest(coalesce(t.tier_rank, 0), private.badge_tier_rank(t.tier)) >= wanted_rank
    ) then
      raise exception 'Badge tier is not earned yet.' using errcode = 'check_violation';
    end if;

    if exists (
      select 1 from public.activity_events e
      where e.user_id = new.user_id
        and e.event_type = 'badge_unlock'
        and e.payload->>'badge_id' = item_id
        and e.payload->>'tier' = tier
    ) then
      return null; -- already recorded: skip quietly, no second notification
    end if;

    previous_tier := new.payload->>'previous_tier';
    if previous_tier is null
       or (previous_tier <> 'locked' and private.badge_tier_rank(previous_tier) = 0)
       or private.badge_tier_rank(previous_tier) >= wanted_rank then
      previous_tier := 'locked';
    end if;

    new.payload := jsonb_build_object(
      'badge_id', item_id,
      'badge_title', item_title,
      'badge_icon', item_icon,
      'tier', tier,
      'previous_tier', previous_tier
    );
    return new;
  end if;

  if new.event_type = 'journey_complete' then
    item_id := new.payload->>'journey_id';
    select c.title, c.icon into item_title, item_icon
    from private.journey_catalog_entry(item_id) c;
    if item_title is null then
      raise exception 'Unknown journey.' using errcode = 'check_violation';
    end if;

    if not exists (
      select 1 from public.user_journey_completions j
      where j.user_id = new.user_id and j.journey_id = item_id
    ) then
      raise exception 'Journey is not complete yet.' using errcode = 'check_violation';
    end if;

    if exists (
      select 1 from public.activity_events e
      where e.user_id = new.user_id
        and e.event_type = 'journey_complete'
        and e.payload->>'journey_id' = item_id
    ) then
      return null;
    end if;

    new.payload := jsonb_build_object(
      'journey_id', item_id,
      'journey_title', item_title,
      'journey_icon', item_icon
    );
    return new;
  end if;

  raise exception 'Unknown activity.' using errcode = 'check_violation';
end;
$$;

revoke all on function private.badge_catalog_entry(text) from public;
revoke all on function private.journey_catalog_entry(text) from public;
revoke all on function private.guard_activity_event() from public;
grant execute on function private.badge_catalog_entry(text) to authenticated, service_role;
grant execute on function private.journey_catalog_entry(text) to authenticated, service_role;
grant execute on function private.guard_activity_event() to authenticated, service_role;

drop trigger if exists activity_events_guard_insert on public.activity_events;
create trigger activity_events_guard_insert
  before insert on public.activity_events
  for each row execute function private.guard_activity_event();

-- 2. Profiles: hide columns the app never reads.
--
-- Friends, and anyone with a pending friend request either way, can read a
-- profile row. Sending someone a request was enough to read their signup
-- device id, who referred them, and the old Stripe ids. Only the columns
-- below are readable from the app now. Server code uses the service role and
-- is not affected.
--
-- A new profiles column is NOT readable from the app until it is added here.

revoke select on public.profiles from anon, authenticated;
grant select (
  id,
  display_name,
  email,
  avatar_url,
  created_at,
  is_pro,
  pro_until,
  bonus_pro_days,
  bonus_menu_scans,
  ranking_preference,
  referral_code,
  referral_status,
  qualified_referral_count,
  progress_generation,
  progress_reset_at,
  push_notification_prefs,
  taste_prior
) on public.profiles to authenticated;

-- 3. Public photo buckets: images only, with a size cap. They had neither, so
-- any signed-in account could host any file of any size on a public URL.
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
where id = 'avatars';

update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
where id = 'wine-photos';
