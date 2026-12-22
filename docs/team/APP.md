# Decanti: team context

The app layer for the Lowcountry Labs agent roles (the `lowcountry` plugin from `RiddellMatt/claude-roles`). Roles read this before working on Decanti. The company vision and targets come from `company-context`. This file points to Decanti's existing docs rather than copying them.

## The app

- **What it is:** a wine journal and ranking app. People log and rank the wines they try, scan wine lists and shop shelves with AI to find what they'll like, and share with friends.
- **Platforms and stack:** iPhone first, Android second. React, Vite and TypeScript in a Capacitor native shell; Supabase for data, sign-in and edge functions; RevenueCat for Pro; AdMob for ads on free accounts. Map of the code: `docs/ARCHITECTURE.md`.
- **Targets:** released on the App Store and Google Play by 2027-01-31; 500 new users by 2027-03-18 (`company/VISION.md` in `claude-roles`). Tracked without a target: paying subscribers and trial-to-paid rate.
- **Business model:** free with limits (cellar and wishlist caps, a few AI scans) and ads; Pro at $60/year (14-day trial) or $6.99/month.

## Personas

The UX tester walks each change as each person who would plausibly meet it. The first four match the taste quiz's "What brings you to Decanti?" answers (`docs/TASTE_QUIZ.md`), so analytics can be compared by the same groups.

| Persona | Who they are | What they want | What trips them up |
| --- | --- | --- | --- |
| The rememberer | Drinks wine socially, forgets what they liked | Save a bottle in seconds and find it again | Long forms, anything that asks for wine knowledge |
| The collector | Owns bottles, knows regions and vintages | Accurate details, ranking, a cellar they trust | Vague data, caps hit without warning, toy-like tone |
| The learner | New to wine, curious, a bit intimidated | Understand what they like and why | Jargon, scores with no explanation, empty screens |
| The sharer | Drinks with friends, likes recommending | Show friends their favourites, see theirs | Friction inviting people, share cards that look bad |
| First-time guest at dinner | Just installed it at a restaurant, no account, weak signal | Scan the wine list now and pick something | Sign-up walls, slow or failed scans, offline errors |
| Large-text reader | Uses a large Dynamic Type size, often older | Read everything without zooming | Cut-off text, overlapping layouts, small tap targets |

## Running and checking

- **Run locally:** `npm ci`, then `npm run dev` (Vite). Without Supabase environment values the app runs in device-only (guest) mode.
- **Checks before a pull request:** `npx tsc -b`, `npm test`, `npm run lint` (warnings must not go up), `npm run build`.
- **Screen sizes and themes:** 375×667 and 430×932, in the Red and White themes.
- **Render harness:** `scripts/harness/` opens the real app in Chromium with a fake backend, in any account state, theme, size, text size, offline, with the iOS tab bar, a toast or the Pro sheet's price footer. Use it instead of writing your own set-up: `docs/RENDER_HARNESS.md`.
- **Design rules:** `DESIGN.md`, and the `no-ui-slop` skill for any UI work (`CLAUDE.md`).
- **Test account:** `testdecanti@gmail.com` (Pro, seeded cellar). Password from the `DECANTI_TEST_PASSWORD` environment variable; never write it anywhere. Ask Matt before resetting or reseeding it.
- **Free test account:** `testdecanti+free@gmail.com` ("Freetester"; free plan, AI scans used up) for the basic on-device scan and the free-plan limits. Its password is stored nowhere: a session that needs it sets a fresh random one through Supabase SQL and keeps it in the scratchpad only (`CLAUDE.md`, "Test account"). Never write it anywhere.
- **What a browser can't show:** the native tab bar, StoreKit purchases, the camera, push, AdMob and safe areas. Say so in reports. For changes to how the native app loads code or files, the iOS simulator and Android emulator workflows can check it (`ios-sim-screens`, `android-emu-screens`; the OCR check is the `ocr` screen). Native-only checks are queued in `docs/team/NATIVE_CHECKS.md` and run in batches, not per feature (up to 25 build minutes per batch; over that, ask). Rules: `CLAUDE.md`.

## Evidence sources

- **Analytics:** PostHog. Filter `app_env = release` to leave out test builds. Events and dashboards: `docs/ANALYTICS.md`.
- **Brief funnels** (the weekly brief reports these; definitions in `docs/ANALYTICS.md`, Dashboards):
  - Revenue: `paywall_viewed` → `checkout_started` → `purchase_completed`, by `source` (dashboard 2).
  - Trial to paid: `trial_started` → `trial_converted`, with `trial_cancelled` alongside (dashboard 11; server events, need the `POSTHOG_KEY` function secret).
  - By kind of user: the activation funnel and `free_limit_reached` → `purchase_completed`, broken down by `user_intent`, with quiz-skippers as their own group (dashboard 15).
- **Errors:** PostHog error tracking (client and edge functions), same doc.
- **Store reviews:** App Store Connect through the `asc-ops` workflow (reads need no approval, but each run costs about a minute of build time; batch them).
- **Reddit:** the `reddit-scout` skill (read only; replies are drafts Matt posts).
- **Past reviews of the app:** `docs/RELEASE_EVALUATION.md`, `docs/LAUNCH_READINESS.md`, `docs/DESIGN_REVIEW.md`, `docs/SECURITY_AUDIT.md`.

## Things only Matt can do

- **Owner to-do list:** `docs/OWNER_TODO.md`. Rules for keeping it are in `CLAUDE.md`.
- **Always needs his approval, beyond the gate:** App Store Connect writes, submissions and price changes; TestFlight and Play builds; simulator or emulator batches beyond 25 build minutes (or not for a native-loading or engine question); resetting the Pro test account; applying migrations or deploying edge functions to production.
- **Merges don't start builds.** Confirmed 2026-12-19 (no `ios-testflight` or `android-play-internal` check on any merge from #320 to #355), and `codemagic.yaml` has no `triggering` block on any workflow since the 2026-12-19 environment session, so a webhook added later can't start one either.
