### Profile saves (42P17)

- [x] **Check profile saves in the app** (2026-12-20, issue #363). Claude applied `20261220_profiles_update_no_recursion.sql` on 2026-12-20 with your OK and checked it on production: the policy reads `(( SELECT auth.uid() AS uid) = id)`, `reset_profile` no longer touches it, and rolled-back saves as the test account worked (name saved; `created_at`, `email`, `is_pro`, `referral_code` and progress unchanged after an attempt to change them; another user's row untouched).
  1. In the app, signed in as the test account: change the display name, a push setting and the ranking choice, close and reopen the app, and confirm they stuck.
  2. A day later, in Sentry, search for `42P17` or "infinite recursion detected in policy for relation profiles": there should be no new errors from `profiles` after 2026-12-20 13:00 UTC.
  Why: until now every profile save failed for every user; this confirms the fix from the app's side.
  **Done 2026-12-30** (build 131, iPhone): the ranking choice and a notification switch changed in the app and are saved on the server, with the display name, and stayed after a restart (Matt). No such error since the fix: none in PostHog, where the app sends its errors (it has no Sentry code, so step 2 named the wrong place), and none in the last day of database logs.
