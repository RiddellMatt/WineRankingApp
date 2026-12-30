### Privacy manifest

- [ ] **Check the privacy manifest after the next TestFlight upload** (2026-12-19, issue #323, privacy manifest PR)
  1. Build 131 was uploaded on 2026-12-29. Look for an App Store Connect email with "ITMS-91053" or "Missing API declaration" (it may go to your Yahoo address). If one comes, paste its list of APIs to Claude.
  2. ~~Fill in App Privacy.~~ Done 2026-12-29 from `docs/LAUNCH_READINESS.md` section 2. The manifest declares the same things, so keep them matching. If you answer differently (for example, location as coarse), tell Claude so the manifest can be changed to match.
  Why: Apple checks the app's own manifest at upload and can reject a build if it's missing an API reason or disagrees with the App Privacy answers.
