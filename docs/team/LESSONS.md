# Lessons

Rules learned the hard way in Decanti, so roles don't repeat mistakes. One line each, newest first, with the date and the issue or pull request it came from. If a lesson applies to every app, propose it for the role definitions in `claude-roles` instead.

- 2026-12-19: An `asc-ops` run stops at the first request that fails, so when probing what the key may do, order the GETs from least to most access: where it stops is the answer. The key-role probe (#361) ran apps → bundle IDs → subscription groups → price schedule → users, and all five passed (users is Admin-only).
- 2026-12-19: Check the cloud environment before the first Codemagic, App Store Connect or test-account step. Only the WineRankingApp environment has the Codemagic token and `DECANTI_TEST_PASSWORD`; a session started on Default got 401s and couldn't run the simulator check or the asc-ops read (#357), and a running session can't be moved over. If `get_environment` says Default, tell Matt at once.
- 2026-12-19: A clean native log only counts if the run kept the whole console. `sim-screenshots.sh` used to keep only the OCR lines, so the first iOS batch couldn't show the #348 error either way; it now keeps `screenshots/app-console.log` (#352). Before calling an error absent, check the log could have shown it.
- 2026-12-18: When a change removes a network dependency, search for offline and error copy that assumed it. #333 bundled the OCR engine but left "Menu scans need a connection" on the basic scan's failure path; QA and UX both caught it.
- 2026-12-18: Render scan and result states without scrolling by hand. Checks and unit tests passed on #331 while the failure card sat under the tab bar at 375×667; only the UX tester's unscrolled render caught it.
- 2026-12-18: Free-scan counting and paywall triggers can move into new files the gate paths don't list (`freeScansAfter` in `src/lib/scanFailure.ts`, #331). The gate's judgment step caught it; that file is now in `gate-paths`.
- 2026-12-12: The release evaluation measured visible boxes for touch targets; check invisible hit areas (`::after`) before reporting a small target (`docs/DEVELOPMENT_PLAN.md`, items 15–16).
