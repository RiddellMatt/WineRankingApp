### Capacitor security update: one look on your iPhone

- [x] **On the first TestFlight build that has the Capacitor update, open the app and sign in** (2026-12-24, issue #592). The update changes the native layer every screen runs on, and a browser can't show that.
  1. Open the build from TestFlight. It should reach the welcome screen or your cellar as fast as before.
  2. Sign out, then sign in the way you normally do. Your wines and their photos should load.
  3. Tap "Find a bottle" on a wine, then "Privacy policy" in Settings. Both should open and close as before.
  Why: if the update broke sign-in or launch, every iPhone user would hit it.
  **Done 2026-12-29:** launch, sign-out and sign-in, "Find a bottle" and the privacy policy all worked on build 131 (Matt).
