### Apple sign-in and account deletion (#615)

Added 2026-12-25 by the day shift. In this order, once the pull request for #615 is merged. Until then, deleting an account works as it does today.

- [ ] **Add three secrets in Supabase** (2026-12-25, issue #615). Supabase → Edge Functions → Secrets. Never paste them in chat.
  1. `APPLE_SIWA_KEY_ID`: the Key ID of the Sign in with Apple key (Apple Developer → Keys; `mobile/APPLE_SIGN_IN.md`, 1C).
  2. `APPLE_SIWA_TEAM_ID`: your Team ID (Apple Developer → Membership details).
  3. `APPLE_SIWA_KEY_P8`: the full text of that key's `.p8` file. If you no longer have the file, create a new key with Sign in with Apple enabled. Don't use the push key unless it also has Sign in with Apple enabled.
  Why: without them the account is still deleted, but Apple isn't told, and App Review can reject an app for that.
- [ ] **Tell Claude the secrets are in** (2026-12-25, issue #615). Claude then deploys the `delete-account` function and checks it. It is safe for the builds people have now.
- [ ] **Ask for an iPhone build after that** (2026-12-25, issue #615). Apple's confirmation sheet at deletion is new native code, so it needs a new TestFlight build.
- [ ] **Check it once on your iPhone, before the App Store submission** (2026-12-25, issue #615). Use a throwaway account made with Continue with Apple, never your own:
  1. More → Edit profile → Delete account, type DELETE, tap Delete account. Apple's sheet opens. Close it: nothing is deleted.
  2. Tap Try again and confirm. The welcome screen opens and says nothing about Apple.
  3. iPhone Settings → your name → Sign in with Apple: Decanti is no longer listed.
  4. Continue with Apple again: it offers to share your name and email, as the first time.
  Why: every test so far used a stand-in for Apple; only a phone shows that Apple really removes it.
