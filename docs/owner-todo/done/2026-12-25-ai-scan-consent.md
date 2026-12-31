### The question before the first AI scan (#616)

- [x] **Run one real AI scan on a phone** (2026-12-25, issue #616), on the next TestFlight build. The question merged on 2026-12-26 (#639) and billing is on (#597).
  1. In the app, scan a menu, tap "Allow AI scan" and check that wines come back.
  **2026-12-29:** the scan went through to Google, but the app then failed on wines with no description (#932). The fix is live since that evening (`scan-menu` version 54, checked with a real scan), so scan the same menu again.
  Why: tests use a stand-in for Google, so this is the first real scan through the new question.
  **Done 2026-12-29:** Matt scanned the same menu on build 131 and the wines appeared. The server logged 40 wines in 5 seconds.
