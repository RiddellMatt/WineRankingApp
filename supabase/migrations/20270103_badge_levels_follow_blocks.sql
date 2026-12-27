-- Issue #613: badge levels follow blocks, like the rest of what friends can see.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, and it doesn't depend on an earlier migration still waiting.
--
-- What it does: the read rule for badge levels gets the condition that journeys
-- and activity already have (20261118_user_blocks_and_reports.sql): a friend
-- reads them only while neither of the two has blocked the other. People still
-- read their own whatever is blocked, which saving a badge level relies on.
--
-- It changes that one rule only: no other policy, and no table, column, grant,
-- trigger, function or row. It can be run twice, and it stops with an error if
-- the rule is missing.
--
-- Right after applying, check (read-only). Expect 1 row, true in every column:
--   select b.cmd = 'SELECT' as reads,
--     b.qual like '%NOT private.users_are_blocked(%' as checks_blocks,
--     b.qual = j.qual as same_as_journeys
--   from pg_policies b
--   join pg_policies j on j.schemaname = 'public'
--     and j.tablename = 'user_journey_completions' and j.policyname = 'user_journey_completions_select'
--   where b.schemaname = 'public'
--     and b.tablename = 'user_badge_tiers' and b.policyname = 'user_badge_tiers_select';
--
-- Tested in scripts/badge-levels-blocks.test.ts.

alter policy user_badge_tiers_select on public.user_badge_tiers
  using (
    user_id = (select auth.uid())
    or (
      private.are_friends((select auth.uid()), user_id)
      and not private.users_are_blocked((select auth.uid()), user_id)
    )
  );

-- To undo (back to the rule as it was on production on 2026-12-27):
--   alter policy user_badge_tiers_select on public.user_badge_tiers
--     using (user_id = (select auth.uid()) or private.are_friends((select auth.uid()), user_id));
