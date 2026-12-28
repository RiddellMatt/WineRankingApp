-- Issue #817: the app can change only a notice's read mark.
--
-- Needs Matt's OK in chat before it is applied. Apply it before
-- 20270107_notification_limits.sql (#614), or in the same sitting; never that
-- one alone. Neither needs the other to run, so the order inside a sitting is
-- free. No app build or edge function depends on it: every build so far sends
-- only read_at when it marks a notice, or all of them, as read.
--
-- It changes nothing else: no policy, function, trigger, row or other grant.
-- Triggers, functions and service_role still write notices. It can be run twice.
-- If the app ever needs to change another field, that field needs its own grant.
--
-- Check, before and after (read-only). Note the "before" for the undo.
-- Expect after: authenticated {read_at}, anon {}, and for service_role every
-- column, as before.
--   select r.rolname, array(
--       select a.attname from pg_attribute a
--       where a.attrelid = 'public.notifications'::regclass and a.attnum > 0 and not a.attisdropped
--         and has_column_privilege(r.oid, a.attrelid, a.attnum, 'update') order by a.attnum) as may_change
--     from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role') order by 1;
--
-- Tested in scripts/notification-read-mark-database.test.ts, and over HTTP in
-- scripts/notification-read-mark-http.test.ts.

revoke update on table public.notifications from anon, authenticated;
grant update (read_at) on table public.notifications to authenticated;

-- To undo (leave out anon if the check showed {} for it before):
--   revoke update (read_at) on table public.notifications from authenticated;
--   grant update on table public.notifications to anon, authenticated;
