### Minimum version (#454)

- [ ] **Try the "Time to update" screen on your phone before release** (2026-12-22, issue #454). Do this on the first TestFlight build that contains it.
  1. Install the build and tell Claude its build number (TestFlight shows it in brackets after the version). Claude opens a one-line pull request setting `testBuild` to that number; approve and merge it.
  2. About 10 minutes after the deploy, force-quit and reopen Decanti. Only "Time to update" should show, with no tab bar and no ad. Tap "Update Decanti": it should leave for the App Store ("not available" is expected until the listing exists).
  3. While it is still blocked, two more looks: turn the phone sideways (title, message and button should all show); and force-quit, turn on airplane mode and reopen (your cellar should open; turn airplane mode off and "Time to update" should appear).
  4. Tell Claude what you saw. Claude opens the pull request that removes `testBuild`; merge it. About 10 minutes later, return to Decanti: your cellar should be back.
  5. When the next TestFlight build is out, one more pass: have Claude block the build you are on (step 1), then install the newer build over it. It should open with your wines and sign-in still there. Tell Claude, so `testBuild` is removed again.
  6. Later, the same on a Google Play internal build.
  Why: if this screen is broken in the first public build, those people can never be told to update.
- [ ] **Later, only when an old build stops working: approve a minimum version** (2026-12-22, issue #454). Nothing to do now. Claude asks with the exact build number, following `mobile/MINIMUM_VERSION.md`; before you say yes, check that build has been public in that store for at least 24 hours. Why: a wrong number locks out everyone on that platform.
