-- Each badge gets its own tier goals instead of 10 / 25 / 50 / 100 for all.
-- Bronze comes in the first session, and Pathfinder diamond is every journey
-- that exists (10), not 100. Mirrors BADGE_THRESHOLDS in src/lib/badges.ts.
-- Every goal is at or below the old one, so this only loosens the check that
-- rejects unearned tiers: apply it before the app release that lowers them.
-- Unknown badge ids keep the old goals.

create or replace function private.badge_tier_requirement(badge_id text, tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when private.badge_tier_rank(tier) = 0 then 0
    when badge_id = 'first_pour' then (array[1, 10, 25, 100])[private.badge_tier_rank(tier)]
    when badge_id = 'explorer' then (array[2, 5, 10, 20])[private.badge_tier_rank(tier)]
    when badge_id = 'curator' then (array[3, 10, 25, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'traveler' then (array[3, 10, 25, 50])[private.badge_tier_rank(tier)]
    when badge_id = 'social' then (array[1, 5, 15, 30])[private.badge_tier_rank(tier)]
    when badge_id = 'pathfinder' then (array[1, 3, 6, 10])[private.badge_tier_rank(tier)]
    when badge_id = 'host' then (array[1, 3, 10, 25])[private.badge_tier_rank(tier)]
    else (array[10, 25, 50, 100])[private.badge_tier_rank(tier)]
  end
$$;

revoke all on function private.badge_tier_requirement(text, text) from public;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.badge_tier_requirement(text, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.badge_tier_requirement(text, text) from authenticated';
  end if;
end
$grants$;
