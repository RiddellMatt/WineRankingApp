# 1. Security rules

Checked 2026-12-24, and brought up to date 2026-12-30. What the proof words mean: [README](README.md). Tests are in `scripts/`.

## What the server accepts and refuses

| Rule | Proof |
|---|---|
| Every table has row-level security on, so the database itself decides who can read or change a row. | Live: 24 of 24 `public` tables |
| People can add, change and delete only their own wines and reactions, add and change only their own badge levels, and add and remove only their own blocks. They can add their own reports and shared links, but no rule lets them change or delete those. | Live: every insert, update and delete policy on these tables is tied to the signed-in account; reports and shared links have an insert policy only |
| The app can't change Pro status, invite rewards, free scan bonuses or the account's email in a profile. 15 fields go back to their old value. | Live: `protect_profile_entitlements`. Code: `profiles-update-policy.test.ts` covers four of them |
| A friend request can be answered only by the person who got it. Guests can't send one. | Live: `guard_friendship_update`, policy `friendships_insert_not_guest` |
| Badge and journey news is rebuilt by the server from its own list, so its text can't be made up. | Live: `guard_activity_event`. Code: `activity-event-guard.test.ts` (the lists match), `activity-badge-grant.test.ts` (an unearned badge, or one for someone else, is refused) |
| The free limit of 20 tasted wines is enforced by the server. The wishlist isn't limited. | Live: `enforce_free_cellar_cap`. Code: `free-cellar-cap.test.ts` |
| Uploads must be images. The limit is 5 MB for profile photos, scans and share cards, and 10 MB for wine photos. Share cards must be PNG. | Live: storage bucket settings |
| People can upload only into their own folder. | Live: storage policies |
| A profile photo's address must be the owner's own file in our storage. | Live: `profiles_avatar_url_own_storage`. Code: `profiles-avatar-url.test.ts` |
| A short list of slurs and swear words is refused in tasting notes and changed display names. | Live: `reject_blocked_phrase` |
| The Android app loads no `http://` content, and neither app opens outside sites inside itself. | Code: [`capacitor.config.ts`](../../capacitor.config.ts) (`allowMixedContent: false`, no `allowNavigation`) |
| The app doesn't insert raw HTML or run text as code. | Code: search of `src/`, `public/` and `site/` for `innerHTML`, `dangerouslySetInnerHTML` and `eval` finds nothing |

## Keys and secrets

| Rule | Proof |
|---|---|
| The app holds only keys that are meant to be public (the Supabase publishable key or the older anon key, PostHog, RevenueCat, AdMob). A build with a Supabase secret key stops. | Record: [security audit](../SECURITY_AUDIT.md), 2026-12-13. Code: `supabase-keys.test.ts` (the build stops) |
| Server keys (Gemini, RevenueCat, push, the Supabase secret key) are read from Supabase function secrets, never from the code. | Code: `Deno.env.get` in [`supabase/functions/`](../../supabase/functions/); the Supabase keys only through [`_shared/keys.ts`](../../supabase/functions/_shared/keys.ts), `supabase-keys.test.ts` |
| The database reads the push secret from Supabase Vault each time it calls a function. Live since 2026-12-26 (#694). | Code: `push-secret-database` test |
| No secret is in the files of this repository. | Code: pattern search of all tracked files, 2026-12-24 |
| No secret is in its history. | Record: security audit, 2026-12-13. Not searched again |
| Which secrets are set on Supabase and Codemagic, and whether each is still needed. | Record: the names on Supabase were compared with the code on 2026-12-29. Every secret the functions need is set, and the unused `PRO_UNLOCK_CODES` was deleted. Values are only in Matt's dashboards |
| GitHub looks for leaked keys by itself, and blocks most of them before they are uploaded. | Live: secret scanning and push protection are on since 2026-12-29 (#595). Record: Matt saw no alerts after the first scan |

Audit finding 8: closed on 2026-12-26 (#618). See the [audit](../SECURITY_AUDIT.md).

## Limits on repeated tries

| What | Limit | Proof |
|---|---|---|
| Wrong promo codes | 5 per account in 24 hours | Code: `server-guards.test.ts`. Record: tried on the live function 2026-12-19 ([to-do](../owner-todo/done/2026-12-19-promo-codes.md)) |
| AI scans, per account | 40 tries in 24 hours, plus the plan's own allowance | Code: [`scanQuota.ts`](../../supabase/functions/_shared/scanQuota.ts), `scan-reservation.test.ts` |
| AI scans, all free accounts together | 400 in 24 hours by default | Code: [`scanPreflight.ts`](../../supabase/functions/_shared/scanPreflight.ts). No secret changes it: `FREE_SCAN_DAILY_CAP` isn't set (Record: 2026-12-29) |
| New guest accounts | 30 per internet address per hour, in Supabase's own limit | Record: Matt set 10 on 2026-12-12 and raised it to 30 on 2026-12-29. The hour is from [Supabase's rate limit docs](https://supabase.com/docs/guides/auth/rate-limits), read 2026-12-25 |
| Sign-in, sign-up and reset tries | Sign-in and session renewal 150, sign-up and reset 30, code checks 30: each per internet address in 5 minutes. All emails together: 100 an hour, and 60 seconds between two to one person | Record: Matt read the Supabase dashboard on 2026-12-29 and raised the email limit from 30 that day |
| Friend lookups | 20 tries per account in 24 hours; the older lookup, which had no limit, is closed | Code: `friend-lookup-http.test.ts`. Live: `friend_profiles_and_lookup_limit` applied 2026-12-25, `profiles_owner_only` 2026-12-30 (#593) |
| Notices from one person to another | In 24 hours: a repeat about the same thing once; 20 to one person; in all, 20 friend requests, and 100 reactions and "tried with you" together. Past that the action works and no notice is sent. Invite notices are exempt | Code: `notification-limits-database.test.ts`. Live: `notification_limits` applied 2026-12-28 (#614) |
| Friend requests waiting for an answer | 50 per account | The same test and migration (#614) |
| Text a push carries | Names 40 characters, wine names 80, on one line; "Someone" or "a wine" instead of a phrase on the app's blocked list | Code: `push-message.test.ts`. Live: `dispatch-notification-push` was deployed after the merge (#614) |

## Keeping parts up to date

| Rule | Proof |
|---|---|
| Builds install the exact versions in `package-lock.json`. | Code: `npm ci` in [`.github/workflows/`](../../.github/workflows/) |
| Types, tests and lint run on every pull request. | Code: [`pr-checks.yml`](../../.github/workflows/pr-checks.yml) |
| Known problems in the parts used by the app are found with `npm audit --omit=dev`. | Code: run 2026-12-25 on `main` after PR #606 (#592) merged: 2 findings, both moderate, not yet tracked in an issue. TestFlight build 131 has the update. GitHub's own alerts are on since 2026-12-29: 16, none in the app or the server functions (#609) |
| Problems in tools that run only on the build machine | Open in #609 |
| Dependabot alerts warn us when a part gets a new advisory; updates are made by hand, not by pull requests it opens. | Live: alerts on, security updates off (read 2026-12-29, #595) |
