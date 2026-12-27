-- Issue #692: changing a reaction follows the same rule as making one.
--
-- Needs Matt's OK in chat before it is applied. No app build or edge function
-- depends on it, and it doesn't depend on 20270101.
--
-- What it does: the update rule on each reaction table gets the conditions the
-- insert rule already has (20261118_user_blocks_and_reports.sql). The app sends
-- the same requests as before. Removing a reaction doesn't change.
--
-- It changes those two rules only: no other policy, and no table, column,
-- grant, trigger, function or row. It can be run twice, and it stops with an
-- error if either rule is missing.
--
-- Right after applying, check (read-only). Expect 4 rows, true in every column:
--   select tablename, cmd,
--     with_check like '%reactor_id = ( SELECT auth.uid() AS uid)%' as own,
--     with_check like '%reactor_id <> target_user_id%' as not_self,
--     with_check like '%are_friends(reactor_id, target_user_id)%' as friends,
--     with_check like '%NOT private.users_are_blocked(reactor_id, target_user_id)%' as no_block,
--     with_check like '%.user_id = %target_user_id%' as theirs,
--     with_check = max(with_check) over (partition by tablename) as same_rule
--   from pg_policies
--   where schemaname = 'public' and cmd in ('INSERT', 'UPDATE')
--     and tablename in ('activity_reactions', 'activity_milestone_reactions')
--   order by 1, 2;
--
-- Tested in scripts/reaction-write-rules-database.test.ts.

alter policy activity_reactions_update on public.activity_reactions
  with check (
    reactor_id = (select auth.uid())
    and reactor_id <> target_user_id
    and private.are_friends(reactor_id, target_user_id)
    and not private.users_are_blocked(reactor_id, target_user_id)
    and exists (
      select 1
      from public.wines w
      where w.id = target_wine_id
        and w.user_id = target_user_id
    )
  );

alter policy activity_milestone_reactions_update on public.activity_milestone_reactions
  with check (
    reactor_id = (select auth.uid())
    and reactor_id <> target_user_id
    and private.are_friends(reactor_id, target_user_id)
    and not private.users_are_blocked(reactor_id, target_user_id)
    and exists (
      select 1
      from public.activity_events ev
      where ev.id = milestone_event_id
        and ev.user_id = target_user_id
        and ev.event_type in ('badge_unlock', 'journey_complete')
    )
  );

-- To undo (back to the two rules as they were on production on 2026-12-26):
--   alter policy activity_reactions_update on public.activity_reactions with check (reactor_id = (select auth.uid()));
--   alter policy activity_milestone_reactions_update on public.activity_milestone_reactions with check (reactor_id = (select auth.uid()));
