# Security audit: 2026-12-13

**Brought up to date 2026-12-24 (#594).** The findings below are kept as written on 2026-12-13; the status table under "Still open" says where each one stands. The current state is in [`docs/security/`](security/README.md). This is our own review, not an outside penetration test.

Prompted by a reel on mass assignment (a server saving whatever fields a request sends). Checked against the live Supabase project, not only the migrations in the repo.

**Scope:** RLS policies and grants on every `public` table, triggers, functions the app can call, storage buckets and their policies, all 11 edge functions (code and deployed `verify_jwt`), the client's Supabase calls, the share page, committed secrets and git history, and the Capacitor config.

**Not covered:** the native iOS and Android code beyond config, RevenueCat and App Store settings, and the Supabase Auth dashboard settings, which these tools can't read apart from the advisor below.

## Fixed in this PR

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Medium | **`activity_events` took any `event_type` and `payload` from the app.** The payload becomes a notification and push to every friend, and the push text is built from `payload.badge_title` and `badge_icon`. A script could push any text to all its friends, get past the blocked-phrase filter, claim badges it never earned, and repeat with no limit. | `20261213_security_audit_fixes.sql` §1: a check before each insert accepts a badge event only for a tier saved in `user_badge_tiers`, and a journey event only for a row in `user_journey_completions`. It rebuilds the payload with the title and icon from a server catalog, records each milestone once (repeats are dropped quietly) and stamps `created_at` itself. `scripts/activity-event-guard.test.ts` fails if the catalog drifts from `badges.ts` or `journeys.ts`. |
| 2 | Medium | **Profiles exposed private columns to friends and to pending friend requests.** Sending anyone a friend request let you read their `signup_device_id`, `referred_by`, `referral_rewarded_at` and the old Stripe ids. The app never reads these. | Migration §2: the app can now read only a named list of columns. A new `profiles` column must be added to that grant before the app can read it (noted in `docs/ARCHITECTURE.md`). |
| 3 | Low | **The public `avatars` and `wine-photos` buckets had no size limit and accepted any file type,** so any account could host any file on a public URL. | Migration §3: images only; 5 MB for avatars, 10 MB for wine photos. |
| 4 | Low | **`dispatch-notification-push` skipped its secret check when `PUSH_DISPATCH_SECRET` was unset,** and it trusted the notification sent in the request body. With the secret missing, any signed-in user could push any text to any account. | It now refuses to run without the secret, and reads the notification from the table by id. |

Tested against a local Postgres 16 with stub tables. The migration runs cleanly twice. Each of the following was tested:
- a forged title is replaced with the real one;
- a repeat is dropped;
- unearned tiers, unknown badges, unfinished journeys and other users' ids are rejected;
- a backdated `created_at` is overwritten;
- server writes skip the check;
- `select *` and hidden columns are denied;
- the app's own column list and its updates still work.

## Still open: owner action or a decision

**Status on 2026-12-24.** Findings 6 and 8 are still open; the other four are closed.

| # | Status | Proof |
|---|---|---|
| 5 | Closed 2026-12-12 | The `wine_shares` table and `share-cards` bucket are live, and the migration is in the live list |
| 6 | Open | Tracked in #593, built as PR #607 (not merged, migrations not applied) |
| 7 | Closed 2026-12-12 | The Supabase security advisor no longer lists it (read again 2026-12-24) |
| 8 | Fixed in the repo, not yet live | `20270101_push_secret_from_vault.sql` (#694, #618). Closed once it is applied; the steps are in `docs/owner-todo/` |
| 9 | Closed in the code | `allowMixedContent: false` in `capacitor.config.ts`. Not checked on an Android device |
| 10 | Closed 2026-12-12 | The table is live; the limit was tried on the live function 2026-12-19 |

Finding 3 has a follow-up for wine photos: #608. Later findings are in the [launch checklist](security/5-launch-checklist.md#still-open).

**As found on 2026-12-13:**

| # | Severity | Finding | Recommendation |
|---|---|---|---|
| 5 | Medium | **Share links are broken.** `20261127_organic_shares.sql` was never applied: the live database has no `wine_shares` table and no `share-cards` bucket, but `wine-share` is deployed. | Apply the migration (listed in `OWNER_TODO.md`). |
| 6 | Medium | **Friends' profiles and friend lookup shared more than the app needs.** | **Fixed in code (#593), pending the migrations.** Friends and pending requests get only id, name and photo (accepted friends also the taste quiz result, shown on their cellar page), and a profile row is readable only by its owner. Lookup returns no email and allows 20 tries per account a day, each counted before it is answered (the `find-friend` edge function). Complete only when `20261227_profiles_owner_only.sql` is in; until then installed builds keep the access they need. The order of the two migrations, the function and the app build is in `docs/owner-todo/`. Checked by `scripts/friend-profile-access.test.ts` (who can read what) and `scripts/friend-lookup-http.test.ts` (the limit). |
| 7 | Low | **Leaked-password protection is off** (Supabase security advisor). | Already in `OWNER_TODO.md`. |
| 8 | Low | **How the push webhook is set up.** #618, with #694. | **Fixed in the repo, not yet live.** The trigger and the three timed jobs read the push secret from Supabase Vault on each call (`20270101_push_secret_from_vault.sql`). Checked by `scripts/push-secret-database.test.ts`. |
| 9 | Low | **Android sets `allowMixedContent: true`** in `capacitor.config.ts`, which lets the WebView load `http://` content inside the app. | Turn it off and check AdMob and images on an Android device. |
| 10 | Low | **`pro_code_attempts` isn't applied yet,** so the Pro code guessing limit is off. | Already in `OWNER_TODO.md`. |

## Checked and fine

- **RLS is on for every `public` table.** Every insert and update policy ties rows to `auth.uid()`. `profiles`, `notifications`, `pro_trials`, the scan-usage tables and `gemini_model_samples` can't be inserted from the app.
- **Entitlements:**
  - `protect_profile_entitlements` resets 15 Pro, referral, progress and account fields (12 on 2026-12-13) on any update from the app;
  - the free 20-wine limit (8 on 2026-12-13) checks Pro on the server;
  - badge tiers can't get ahead of the cellar (`reject_restored_badge_tier`);
  - friend requests can only be answered by the person who received them (`guard_friendship_update`).
- **Functions the app can call:** all 6 SECURITY DEFINER RPCs (`claim_signup_event` was added since) check `auth.uid()`, set `search_path`, and can't be called signed out. `reward_referrer_on_payment` is server-only.
- **Edge functions:**
  - each signed-in one takes the user from the JWT (`_shared/auth.ts`), never from the body;
  - `revenuecat-webhook` and `send-trial-reminders` fail closed on their secrets;
  - the `verify_jwt` settings deployed match `config.toml`;
  - AI scans reserve quota on the server before calling Gemini.
- **Share pages:** `share.html` and `top.html` write every value as text, never as HTML, and load their share by its random id, so a copied address stops working with the share (within 5 minutes, the cache). A share goes only when its account is deleted; taking one back is #552. The sharer's account id is in neither the address nor the data: `wine-share` passes the card image on from the public `share-cards` bucket, whose own paths contain it (`scripts/share-links.test.ts`, `scripts/site-render.test.ts`).
- **Client:** no `dangerouslySetInnerHTML`, `innerHTML` or `eval`. The bundle contains only publishable keys: Supabase anon, PostHog, RevenueCat public and AdMob ids.
- **Secrets:** none committed and none in git history. This repository is public, so a secret must never be committed; GitHub's own secret scanning is off (#595).
- **Storage:** writes to every bucket are limited to the user's own `{uid}/` folder. AI scan uploads are private and capped at 5 MB of images.
