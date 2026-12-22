# Roadmap

What's planned, in progress and recently shipped for Decanti. The CEO updates it every Friday. Newest first in each section; link the issue or pull request. Release-prep history before 2026-12-18 is in `docs/DEVELOPMENT_PLAN.md`.

## Now (this cycle): release by 2027-01-31

- Run the Android emulator check of the bundled OCR engine (queued in `docs/team/NATIVE_CHECKS.md`; billing is on, one run through the spend guard), then the offline basic-scan check on a phone (`docs/OWNER_TODO.md`).
- #393 launch funnel events: on a dev build `signed_up`, `user_intent_set`, `free_limit_reached` and `paywall_viewed` arrive and the edge-function PostHog key works (PR #394, gate:board). Release `signed_up`, `checkout_started`, `purchase_completed` and `trial_started` wait on the next TestFlight build and Matt's Sandbox purchase. Follow-ups: #395 badge save race (p2).
- Code items blocking release are GitHub issues labelled `p0`. Steps only Matt can do (company accounts, store listing, Sandbox purchase, device pass) stay in `docs/OWNER_TODO.md` and `docs/LAUNCH_READINESS.md` section (b).

## Next: the first 90 days after release (toward 500 new users)

- Before the next app build: #475 merged (p1, PR #476), #452 part B in (it tries once more before a guest account is given up), and the queued iPhone checks run.
- #439 The app and site say "$60/year"; the App Store charges $59.99 (p1, goes to the board). #440 Website: add a support page and fix the free-scan count (p1, goes to the board).
- #452 part B, what is left: opening your own cellar offline when the sign-in has expired, instead of the welcome screen (p1).
- #459 Apple and Google errors on that sheet don't show on a phone (p2).
- Large-text and offline leftovers: #438 guide card, #444 Pro sheet, #446 share sheet and import sheet (p2). #448 Edit profile: saving your name offline says "Not signed in" (p2).
- #432 Same-wine matching: remaining false matches (producers with overlapping names) and missed wines (p2). #433 Scan results are lost after adding a wine; unclear add form and reasons (p2). #423 The friends line can name a different bottle (p2).
- #460 Menu result cards: lists priced "48 €" mix two layouts on an iPhone SE (p2). #413 Android keyboard and the offline pill (p2). #419 Rank reveal: headline spacing, ties and long names (p2; points 1 and 2 shipped in PR #445).
- #381 Ranking question at large text: weak scroll cue, choice titles that don't scale (p2).
- #334 Signed-in users who are offline should fall back to the on-device scan (p2; touches scan counting, so it will go to the board).
- #335 The offline banner covers the bottom of scan results (p2).
- Growth plan in `docs/LAUNCH_READINESS.md` ("Growth: five changes for the first 90 days").

## Later

- Decide on "bottles at home" about 4 weeks after launch (`docs/COLLECTOR_SPEC.md`).

## Shipped

- 2026-12-22: #458 closing the Google or Apple browser without signing in makes "Save your account" and the welcome screen ready again within a second, silently, and a sign-in that finishes later still counts (PR #PRNUM, gate:board). The render harness has a stand-in phone browser. Phone checks are queued in `docs/team/NATIVE_CHECKS.md`.
- 2026-12-22: #452 part A, email on the welcome screen can't replace an account saved on the phone: it opens that account first, or says it will once it reconnects, and "Use another account" asks before ending one that won't come back (PR #470, gate:board; QA and UX pass). iPhone checks are queued in `docs/team/NATIVE_CHECKS.md`.
- 2026-12-22: #440 website, a support page at `/support.html` (get help, free AI scans, restore, cancel, delete account) linked from five footers, and three copy lines corrected (5 free AI scans not 2, label scans are not Pro-only, rank is by score) (PR #468, gate:board because the site deploys on merge; QA and UX pass). After the deploy: Matt tests the support inbox and approves the store support-link change. Leftovers: #469.
- 2026-12-22: #462 offline or when the profile can't be read, a Pro member keeps Pro (no limit banners, Pro sheet, locked scores or ads); the saved plan belongs to one account, so the next person on the phone never inherits it; the profile reloads on reconnect, "Try again" and return to the app; a store purchase or restore isn't undone by a slow or stale read (PR #471, gate:board for money, merged 2026-12-22; QA and the gate passed the merged head, UX passed before the rule change, which added no screen or copy). Paid Pro is trusted for 7 days from the first open that couldn't confirm the plan (Matt, 2026-12-22). Phone checks queued. Leftovers: #473.
- 2026-12-22: #429 offline, the cellar saved on the phone survives opening the app with no connection; a cold start no longer cancels "How was it?" reminders, and one account's wines stay out of another's saved copy (PR #461, gate:board, merged on Matt's OK; QA and UX pass). Phone check queued in `docs/team/NATIVE_CHECKS.md`. Leftovers: #462 (p1, before the next build), #465.
- 2026-12-22: #428 offline, "Try it first", Apple and Google say a connection is needed and work once it returns, without a relaunch, and signing out sticks even with no connection (PR #453, gate:board; QA and UX pass). iPhone checks are queued in `docs/team/NATIVE_CHECKS.md`. Follow-ups: #452 (p1), #458 (p1), #459 (p2).
- 2026-12-22: #405 scan result cards with a wide price ("$18 / $72", "$14.50") give their buttons full width instead of letting the labels collide; ordinary prices look the same (PR #449, gate:board; QA and UX pass, Matt accepted the "48 €" case in #460). The iPhone check is queued in `docs/team/NATIVE_CHECKS.md`.
- 2026-12-22: #406, #414 and #419 points 1 and 2: at large text, the share sheet, rank reveal, 21+ dialog, wine details, badge tiers and taste quiz keep their text and buttons on screen (PR #445, gate:board; QA and UX pass). Leftovers: #446 (p2).
- 2026-12-22: #416 at large text, the Pro sheet can always be closed and shows whole prices, with a down arrow when the plans are further down (PR #443, gate:board; UX pass, QA with follow-ups only). Leftovers: #444 (p2).
- 2026-12-22: #412 offline, the pill no longer covers "Try it first" on the welcome screen or Skip and Next in the guide (PR #434, gate:board; QA and UX pass). Leftovers: #438 (p2). Phone checks for all three are queued in `docs/team/NATIVE_CHECKS.md` for before the next app build.
- 2026-12-22: #409 changing or removing a profile photo shows plain messages when it fails: offline says so instead of "Not signed in", and no raw server text appears (PR #447, gate:auto; QA and UX pass). Reaches phones with the next app build. Leftovers: #448 (p2).
- 2026-12-22: #421 App Store listing written (version 1.0, not submitted): name "Decanti: Wine Journal & Cellar", subtitle "Menu scanner & bottle ratings", keywords, description, categories and links, drafted by the Growth trial (claude-roles #44) and approved by Matt. No code change.
- 2026-12-22: #424 shared render harness: one committed way to open the app as a guest, free or Pro account in either theme, at both sizes, with large text, offline, the iOS tab-bar inset, a toast or the real Pro price footer, with the backend answered locally (`docs/RENDER_HARNESS.md`; PR #422, QA pass with notes, UX no blockers, gate:board for the test-only Pro footer switch Matt approved). Follow-ups: #435 (p2). Trial: claude-roles #43.
- 2026-12-22: #404 scans say "In your cellar, you rated it" only for a wine the person has: the producer and the rest of the name must agree, and one match drives the score, reason and button on each card. Another vintage is named, with "Add the 2021" (PR #425, gate:board; QA and UX pass). A check on real menus before the next store build is in `docs/OWNER_TODO.md`.
- 2026-12-22: #411 the 2 profile photos stored before #408 re-saved without camera metadata (production only, no code change; neither had a location).
- 2026-12-22: #415 the "Your new #1" and "Your first ranked wine" headlines show in the White theme; they were invisible. Both themes now use the solid reward colour, so Red goes from a gradient to solid gold (PR #417, QA and UX pass).
- 2026-12-22: #407 upload safety (PR #408, QA and UX pass; migration, functions and daily job live and checked on production): scan photos are deleted after every scan, `share-cards` takes only PNGs up to 5 MB, and profile photos lose their metadata from the next app build.
- 2026-12-22: #390 part A: offline, every sheet scrolls clear of the offline pill, and the pill stays off pinned buttons (PR #410, gate:board; QA passes the final version, UX passed the round before it). Part B, the gap above the iOS tab bar, waits on an iPhone look (`docs/team/NATIVE_CHECKS.md`), so #390 stays open.
- 2026-12-21: #388 "Add to cellar" and "Save" on scan result cards no longer overlap at large text: the card gives its text and buttons the full width, and the buttons stack when they don't fit (PR #403, QA and UX pass). Phones 360px wide or narrower get this layout at normal text too.
- 2026-12-21: #397 test accounts don't count toward the 500: the app tags `testdecanti` addresses with `$internal_or_test_user` (on-device match, email not sent; Matt approved), the known test person is tagged, and the [New users toward 500](https://us.posthog.com/project/802478/insights/ll4rukXB) insight is on the launch dashboard with the test filter (PR #401). The after count waits on a TestFlight build with #401.
- 2026-12-21: #396 `signed_up` once per account: a server-side claim replaces the 10-minute phone-clock rule (PR #398, migration applied and checked on production). Pre-TestFlight iOS batch passed and a TestFlight build went out (PR #399).
- 2026-12-20: #376 the ranking question can be skipped: "Not now" saves nothing (both count equally) and it comes back at most once a week per device; the footer stays visible at large text (PR #380). It never re-showed on fresh accounts; the test account had simply never answered. Matt approved the two new analytics events and the snooze clearing.
- 2026-12-20: #375 `register_my_device` works again: the conflict target is named by its constraint, so devices of signed-in users are recorded for the referral check (PR #378, applied and checked on production; Matt accepted that shared phones fail the referral device check).
- 2026-12-20: #366 `profiles.avatar_url` limited to the owner's file in our `avatars` bucket (CHECK constraint), and the sign-in triggers no longer copy pictures from sign-in details, so new Google users start with initials (PR #373, applied and checked on production).
- 2026-12-20: #363 profile saves work again: owner-only `profiles_update` policy, with `created_at` and `email` locked (PR #365, applied and checked on production). #322 store links ready and hidden until each listing is live (PR #364). #367 Stripe leftovers removed: columns dropped, `revenuecat-webhook` v33 (PR #368). Claude applies migrations and deploys once Matt approves (PR #370).
- 2026-12-19: #324 the basic scan works offline: the OCR engine ships with the app, no jsDelivr (PR #333; checked in the iOS simulator, both cores). #336 native checks on Codemagic: OCR check screen, `ios-sim-screens` and `android-emu-screens` (PR #337), a queue so native checks run in batches (PR #338, `docs/team/NATIVE_CHECKS.md`) and a runaway-build guard (PR #339, `docs/SPEND_OVERRIDE.md`).
- 2026-12-18: #325 a failed menu scan offers a next step (PR #331).
- 2026-12-18: Decanti put on the Lowcountry Labs agent system (this pull request).
