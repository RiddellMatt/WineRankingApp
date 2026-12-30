### App Privacy answers (#538)

- [x] **Match the App Privacy answer to the new data** (2026-12-25, issue #538). About 3 minutes, at a computer, before the build with #538 goes to review.
  1. App Store Connect → Decanti → App Privacy → **Usage Data → Advertising Data**. If you haven't filled in App Privacy yet, use `docs/LAUNCH_READINESS.md` section 2, which includes this.
  2. Under what it's used for, keep **Third-Party Advertising** and add **Analytics**. It stays linked to the user. Leave the tracking answer as it is.
  Why: the app now records which ad or link led to an install, next to the account. Apple can reject a build whose answers leave data out.
  **Done 2026-12-29:** all 12 data types were filled in, checked by screenshot against `docs/LAUNCH_READINESS.md`, and published by Matt.
