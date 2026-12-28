-- Issue #802: the same badge or journey, sent twice at the same moment, is saved once.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, and it can go in before or after 20270107, 20270108 and 20270109.
--
-- What it does: the activity guard (private.guard_activity_event, from
-- 20261213_security_audit_fixes.sql) skips an entry that is already saved, but
-- two at once couldn't see each other. It now takes a lock before it looks, one
-- per person, kind of entry, badge or journey, and tier. The second waits for the
-- first, then is skipped quietly, as a later repeat always was. The lock ends
-- with the request.
--
-- It replaces this one function and adds only the two "perform" lines and their
-- comments. No policy, trigger, table, row or grant changes. It can be run twice.
-- The guard stays without security definer on purpose: it skips its checks unless
-- current_user is 'authenticated'. If 20261213_security_audit_fixes.sql is ever
-- run again, run this file after it.
--
-- Check, before and after (read-only):
--   select md5(regexp_replace(regexp_replace(prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')) as body,
--     prosecdef as definer, proconfig as config, proacl as grants
--   from pg_proc where oid = 'private.guard_activity_event()'::regprocedure;
-- Expect body e555370326af26bdf7d6f4433e0237d5 before, and
-- 2eadea140c5ad0cf27c578a1287d18d3 after. Both times definer is false and config
-- is {search_path=public}, and the grants don't change. With any other body
-- before, stop: the live function isn't the one this file was written from.
-- The check drops comments before it takes the fingerprint: production's copy
-- of the function doesn't have the three comments in the 20261213 file.
--
-- Tested in scripts/activity-guard-concurrency.test.ts.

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

    -- The same entry sent twice at once: the second waits here until the first is
    -- saved, so the check below sees it.
    perform pg_advisory_xact_lock(hashtextextended(
      'activity_event:' || new.user_id || ':badge_unlock:' || item_id || ':' || tier, 0));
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

    -- As for badges, above.
    perform pg_advisory_xact_lock(hashtextextended(
      'activity_event:' || new.user_id || ':journey_complete:' || item_id, 0));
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

-- To undo: run the "create or replace function private.guard_activity_event()"
-- statement in 20261213_security_audit_fixes.sql again, that statement only.
