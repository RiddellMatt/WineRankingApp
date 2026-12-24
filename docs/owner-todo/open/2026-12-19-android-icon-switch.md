### Android icon switch

- [ ] **Check switching the app icon works on an Android phone** (2026-12-19, issue #343, first-launch fix PR)
  1. On an Android build with this change (internal track), open Settings → Account and pick the Red icon. The launcher icon should turn burgundy. The app may close once when you switch; that's expected.
  2. Reopen it from the launcher, then switch back to White: the default icon should return. Relaunch once more and check the app stays open.
  3. If the launcher icon ever vanishes, uninstall and install again, and tell Claude.
  Why: this PR changed how Android switches icons (Red used to switch itself off again straight after turning on), and the emulator run could only check a fresh install, not tapping through Settings.
