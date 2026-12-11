-- Badge goals per badge, and a fifth tier: Platinum, between Gold and Diamond.
--
-- Every badge used 10 / 25 / 50 / 100. Now each has its own goals, bronze comes
-- in the first session and diamond is reachable (Pathfinder diamond is every
-- journey there is). Mirrors BADGE_THRESHOLDS in src/lib/badges.ts.
--
-- Builds already in the App Store don't know platinum. If it were written to
-- `tier` they would sum badge XP as NaN and send gold back over it. So:
--   * tier_rank (new) holds the real tier, 0 locked to 5 diamond.
--   * tier keeps only the values old builds know; platinum is stored as gold.
--   * The trigger keeps the two in step and never lowers a stored tier.
--
-- Every goal is at or below the old one for the same tier, so old builds are
-- never refused a tier they could earn before. Apply this before releasing the
-- build that reads tier_rank: that build selects the column.

alter table public.user_badge_tiers
  add column if not exists tier_rank smallint check (tier_rank between 0 and 5);

create or replace function private.badge_tier_rank(tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case tier
    when 'bronze' then 1
    when 'silver' then 2
    when 'gold' then 3
    when 'platinum' then 4
    when 'diamond' then 5
    else 0
  end
$$;

create or replace function private.badge_tier_from_rank(tier_rank integer)
returns text
language sql
immutable
set search_path = public
as $$
  select (array['bronze', 'silver', 'gold', 'platinum', 'diamond'])[tier_rank]
$$;

-- Goals for bronze, silver, gold, platinum and diamond. Mirrors BADGE_THRESHOLDS
-- in src/lib/badges.ts (scripts/badge-goals.test.ts checks they match).
create or replace function private.badge_tier_requirement(badge_id text, tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when private.badge_tier_rank(tier) = 0 then 0
    when badge_id = 'first_pour' then (array[1, 10, 25, 50, 100])[private.badge_tier_rank(tier)]
    when badge_id = 'explorer' then (array[2, 5, 10, 15, 20])[private.badge_tier_rank(tier)]
    when badge_id = 'curator' then (array[3, 10, 25, 35, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'traveler' then (array[3, 10, 25, 35, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'social' then (array[1, 5, 15, 20, 30])[private.badge_tier_rank(tier)]
    when badge_id = 'pathfinder' then (array[1, 3, 6, 8, 10])[private.badge_tier_rank(tier)]
    when badge_id = 'host' then (array[1, 3, 10, 15, 25])[private.badge_tier_rank(tier)]
    else (array[10, 25, 50, 75, 100])[private.badge_tier_rank(tier)]
  end
$$;

create or replace function private.reject_restored_badge_tier()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  current_gen bigint;
  previous_rank integer := 0;
  next_rank integer;
  final_rank integer;
  needed integer;
  available integer;
begin
  select p.progress_generation into current_gen
  from public.profiles p
  where p.id = NEW.user_id;

  if coalesce(current_gen, 0) > 0
     and coalesce(NEW.earned_generation, 0) < current_gen then
    raise exception 'Points were reset. Open the app again before earning more.';
  end if;

  -- tier_rank is the real tier (4 = platinum). tier is what builds without
  -- platinum read, so platinum is stored there as gold. Those builds send only
  -- tier; on an update tier_rank then still holds the stored rank.
  if TG_OP = 'UPDATE' then
    previous_rank := greatest(coalesce(OLD.tier_rank, 0), private.badge_tier_rank(OLD.tier));
  end if;
  next_rank := greatest(coalesce(NEW.tier_rank, 0), private.badge_tier_rank(NEW.tier));

  -- A stored tier is never lowered. A build that doesn't know platinum would
  -- otherwise send gold back over it. A progress reset deletes the rows instead.
  final_rank := greatest(previous_rank, next_rank);

  if final_rank > previous_rank then
    needed := private.badge_tier_requirement(NEW.badge_id, private.badge_tier_from_rank(final_rank));
    available := private.badge_progress_upper_bound(NEW.user_id, NEW.badge_id);
    if needed > available then
      raise exception 'Badge tier is ahead of this cellar.';
    end if;
  end if;

  NEW.tier_rank := final_rank;
  NEW.tier := case
    when final_rank = 0 then 'locked'
    when final_rank = 4 then 'gold'
    else private.badge_tier_from_rank(final_rank)
  end;

  return NEW;
end
$$;

revoke all on function private.badge_tier_rank(text) from public;
revoke all on function private.badge_tier_from_rank(integer) from public;
revoke all on function private.badge_tier_requirement(text, text) from public;
revoke all on function private.reject_restored_badge_tier() from public;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.badge_tier_rank(text) from anon';
    execute 'revoke all on function private.badge_tier_from_rank(integer) from anon';
    execute 'revoke all on function private.badge_tier_requirement(text, text) from anon';
    execute 'revoke all on function private.reject_restored_badge_tier() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.badge_tier_rank(text) from authenticated';
    execute 'revoke all on function private.badge_tier_from_rank(integer) from authenticated';
    execute 'revoke all on function private.badge_tier_requirement(text, text) from authenticated';
    execute 'revoke all on function private.reject_restored_badge_tier() from authenticated';
  end if;
end
$grants$;

-- Fill tier_rank for rows stored before this column. The trigger is off for the
-- backfill so the reset check doesn't refuse rows from before a reset.
alter table public.user_badge_tiers disable trigger user_badge_tiers_reject_restored_points;
update public.user_badge_tiers
set tier_rank = private.badge_tier_rank(tier)
where tier_rank is null;
alter table public.user_badge_tiers enable trigger user_badge_tiers_reject_restored_points;
