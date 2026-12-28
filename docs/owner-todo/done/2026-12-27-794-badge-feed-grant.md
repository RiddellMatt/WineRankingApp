### Badges in the friends feed (#794)

Added 2026-12-27 by the engineer (issue #794). Friends never see "earned a badge": the database refuses every one of these entries because one permission is missing. The fix is a one-line migration. It needs no app build.

- [x] **OK the badge feed migration** (2026-12-27, #794). Done 2026-12-27: Matt said "Proceed" in the day shift chat; applied as `20261228034302 activity_guard_tier_rank_grant`; the permission reads true and the test entry showed one row, "First Pour", rolled back. Tell Claude in chat, "apply the badge feed migration", and stay in the chat while it runs, about 2 minutes. Claude does the rest:
  1. Reads the permission before. It must say `false`:

     ```sql
     select has_function_privilege('authenticated', 'private.badge_tier_rank(text)', 'execute') as may_rank;
     ```

  2. Applies `20270106_activity_guard_tier_rank_grant.sql`, which runs only this:

     ```sql
     grant execute on function private.badge_tier_rank(text) to authenticated;
     ```

  3. Reads the permission again. It must say `true`.
  4. Tries a real badge entry as the test account and takes it back, so nothing is stored or sent. It must show one row, "First Pour":

     ```sql
     begin;
     select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true)
       from auth.users where email = 'testdecanti@gmail.com';
     set local role authenticated;
     insert into public.activity_events (user_id, event_type, payload)
       select auth.uid(), 'badge_unlock', jsonb_build_object('badge_id', badge_id, 'tier', 'bronze')
       from public.user_badge_tiers where user_id = auth.uid() and badge_id = 'first_pour'
       returning event_type, payload;
     rollback;
     ```

  Afterwards friends start getting badge notices they haven't been getting. To undo it: `revoke execute on function private.badge_tier_rank(text) from authenticated;`.
  Why: friends are how one user brings another, and today a friend's badge never shows in the feed.
