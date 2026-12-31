### iPhone and Android: on the TestFlight build from #301 (started 2026-12-12)

The iOS build from #301 finished and uploaded to TestFlight on 2026-12-12. Android hasn't been built: ask Claude when you want it. You start builds by asking; automatic builds on push are off by choice. When you're happy with a build, submit it for App Store review.

- [ ] **Release fixes** (2026-12-12, release plan PR #297; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. Offline saves: sign in, Airplane Mode on, add a wine and delete another, force-quit and reopen: both changes show. Airplane Mode off and reopen: they're in your account. **Done on iPhone 2026-12-30** (build 131): the wine added offline and the one deleted offline both reached the account.
  2. Google and Apple sign-in still work (no blank page).
  3. More, then any settings page: the More list slides a little left under the new page and back on Back.
  4. Scroll the cellar, switch to Stats and back: same place. Tap Cellar again: scrolls to the top. **Done on iPhone 2026-12-30.**
  5. Delete a throwaway account with a wine photo: the photo URL no longer opens.
  6. Android: AdMob banners and wine photos still load.
  7. Forgot password: the keyboard offers the code from Mail, it fills all six boxes; a wrong code turns them red and shakes. **Done on iPhone 2026-12-30**, except that nobody noted whether the keyboard offered the code.
- [x] **Button feedback** (2026-12-12, PR #300):
  1. Tap a wine's heart: it pops with a light tap; unfavouriting gives neither.
  2. More, then Push notifications: iOS-style switches; tapping the text or the switch flips it with no blue flash; with "Allow push notifications" off, the others are greyed out.
  3. Social with no friends: Copy link shows "Copied" for about 1.5 seconds and the link pastes.
  **Done on iPhone 2026-12-30** (Matt, build 131).
  Why (both phone groups): haptics, native transitions, offline storage and code autofill only show on a real phone.
