# Roadmap

What's planned, in progress and recently shipped for Decanti. The CEO updates it every Friday. Newest first in each section; link the issue or pull request. Release-prep history before 2026-12-18 is in `docs/DEVELOPMENT_PLAN.md`.

## Now (this cycle): release by 2027-01-31

- Run the Android emulator check of the bundled OCR engine (queued in `docs/team/NATIVE_CHECKS.md`; billing is on, one run through the spend guard), then the offline basic-scan check on a phone (`docs/OWNER_TODO.md`).
- Next: #375 `register_my_device` fails on every call (p1, referrals, so it goes to the board) and #376 the "Personalize your rankings" modal shows on every load for the test account (p1, check first). Both found in #366's UX test.
- Code items blocking release are GitHub issues labelled `p0`. Steps only Matt can do (company accounts, store listing, Sandbox purchase, device pass) stay in `docs/OWNER_TODO.md` and `docs/LAUNCH_READINESS.md` section (b).

## Next: the first 90 days after release (toward 500 new users)

- #334 Signed-in users who are offline should fall back to the on-device scan (p2; touches scan counting, so it will go to the board).
- #335 The offline banner covers the bottom of scan results (p2).
- Growth plan in `docs/LAUNCH_READINESS.md` ("Growth: five changes for the first 90 days").

## Later

- Decide on "bottles at home" about 4 weeks after launch (`docs/COLLECTOR_SPEC.md`).

## Shipped

- 2026-12-20: #366 `profiles.avatar_url` limited to the owner's file in our `avatars` bucket (CHECK constraint), and the sign-in triggers no longer copy pictures from sign-in details, so new Google users start with initials (PR #373, applied and checked on production).
- 2026-12-20: #363 profile saves work again: owner-only `profiles_update` policy, with `created_at` and `email` locked (PR #365, applied and checked on production). #322 store links ready and hidden until each listing is live (PR #364). #367 Stripe leftovers removed: columns dropped, `revenuecat-webhook` v33 (PR #368). Claude applies migrations and deploys once Matt approves (PR #370).
- 2026-12-19: #324 the basic scan works offline: the OCR engine ships with the app, no jsDelivr (PR #333; checked in the iOS simulator, both cores). #336 native checks on Codemagic: OCR check screen, `ios-sim-screens` and `android-emu-screens` (PR #337), a queue so native checks run in batches (PR #338, `docs/team/NATIVE_CHECKS.md`) and a runaway-build guard (PR #339, `docs/SPEND_OVERRIDE.md`).
- 2026-12-18: #325 a failed menu scan offers a next step (PR #331).
- 2026-12-18: Decanti put on the Lowcountry Labs agent system (this pull request).
