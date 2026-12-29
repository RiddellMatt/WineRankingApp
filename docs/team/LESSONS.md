# Lessons

Rules learned the hard way in Decanti, so roles don't repeat mistakes. One line each, newest first, with the date and the issue or pull request it came from. This file stays at 15 lines or fewer. If a lesson applies to every app, propose it for the role definitions in `claude-roles` instead.

- 2026-12-29: When a change skips, merges or replaces a wine as a duplicate, test it from the losing side: list who recorded each wine and what the cellar has, and prove none disappears. When the app can't tell, keep both. In #877 the fix for duplicates silently dropped a guest's wine, and only a QA re-check caught it (PR #896).
- 2026-12-25: The render harness runs with reduced motion, so it can't see a bug that lives inside an animation. When a change waits on, or can be interrupted by, a slide or a swipe back, add a case with motion on (#649: Apple's sheet could still open after Back, and only a QA re-check caught it).
- 2026-12-23: Before telling Matt what a matching or typing rule makes worse, count the changed lines by hand. A script's answer key built from the same text as the rule shares its faults: the Rosé rule was quoted as 2 wrong reds and was 11 (#537, PR #551).
- 2026-12-23: Hold a change to native launch code until a simulator run on a sealed build has recorded it, and read the frames. #484 passed three reviewers in Chromium and its first simulator run showed a black launch screen.
- 2026-12-23: When a change keeps, restores or ends a saved account, or queues changes for later, test it under the failures it handles: the moment the connection returns, a sign-out and a second person signing in mid-send, and each store failing on its own (photo storage answering 429, 500 or 503 while the wine table works). Tap anything that gives an account up (#453, #470, #499).
- 2026-12-22: When a change moves controls near the bottom of the screen, or adds something sticky or solid, check it by pixels (hidden against shown) and by hit tests with a toast and the real Pro footer (`docs/RENDER_HARNESS.md`). Each check alone missed a fault (#443, #410).
- 2026-12-22: When a change touches a scan card or `predictScore`, compare it with `main` as a free account with the quiz done and fewer than 3 rated wines. #425 changed who sees the locked Pro prompt with no paywall file in the diff.
- 2026-12-22: Before asking Matt to approve a change to users' stored files, work out how it will be done and ask for both at once. #411 needed a temporary edge function, so he approved it twice.
- 2026-12-20: Give a fresh-account reproduction on production a cap: one guest per scenario, ids written down as they are made. The #376 repro made 18 guests, 11 of them by mistake.
- 2026-12-18: When a change removes a network dependency, search for offline and error copy that assumed it (#333 left "Menu scans need a connection" behind).
- 2026-12-12: Check invisible hit areas (`::after`) before reporting a small touch target (`docs/DEVELOPMENT_PLAN.md`, items 15–16).
