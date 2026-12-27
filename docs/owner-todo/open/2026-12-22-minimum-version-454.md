### Minimum version (#454)

- [ ] **On the next TestFlight build: update over a blocked build** (2026-12-22, updated 2026-12-26, issue #454). The screen itself passed on Matt's iPhone on 2026-12-26 (TestFlight build 129, #758 and #759): only "Time to update" shows, also sideways; the button leaves for the App Store; offline the cellar opens, and the screen returns on reconnecting; once unblocked, the cellar comes back without a restart.
  1. When the next build is in TestFlight, don't install it yet. Tell Claude, who opens a one-line pull request that blocks the build you are on; approve it.
  2. About 10 minutes after it merges, open Decanti (it shows "Time to update"), then install the new build from TestFlight. It should open with your wines and sign-in still there.
  3. Tell Claude, who opens the pull request that removes the block.
  Why: it shows that someone who has to update keeps their wines and account.
- [ ] **Later: the same screen on Android** (2026-12-22, issue #454), on a Google Play internal build. Claude sets the block and gives the steps.
- [ ] **Later, only when an old build stops working: approve a minimum version** (2026-12-22, issue #454). Nothing to do now. Claude asks with the exact build number, following `mobile/MINIMUM_VERSION.md`; before you say yes, check that build has been public in that store for at least 24 hours. Why: a wrong number locks out everyone on that platform.
