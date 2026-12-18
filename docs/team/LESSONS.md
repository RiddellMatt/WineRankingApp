# Lessons

Rules learned the hard way in Decanti, so roles don't repeat mistakes. One line each, newest first, with the date and the issue or pull request it came from. If a lesson applies to every app, propose it for the role definitions in `claude-roles` instead.

- 2026-12-18: Run iPhone checks first and Android only after iPhone passes (Matt's rule). On #337, three bugs (no SE simulator, the "Open in Decanti?" prompt, a script passing with no evidence) cost 18.3 iOS minutes; in parallel, Android would have paid for the shared ones again. Also: a check that passes on screenshots alone isn't a check; require a machine-readable PASS line.
- 2026-12-18: When a change removes a network dependency, search for offline and error copy that assumed it. #333 bundled the OCR engine but left "Menu scans need a connection" on the basic scan's failure path; QA and UX both caught it.
- 2026-12-18: Render scan and result states without scrolling by hand. Checks and unit tests passed on #331 while the failure card sat under the tab bar at 375×667; only the UX tester's unscrolled render caught it.
- 2026-12-18: Free-scan counting and paywall triggers can move into new files the gate paths don't list (`freeScansAfter` in `src/lib/scanFailure.ts`, #331). The gate's judgment step caught it; that file is now in `gate-paths`.
- 2026-12-12: The release evaluation measured visible boxes for touch targets; check invisible hit areas (`::after`) before reporting a small target (`docs/DEVELOPMENT_PLAN.md`, items 15–16).
