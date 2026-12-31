### Apple sign-in and account deletion (#615)

Added 2026-12-25 by the day shift. The app change was merged on 2026-12-26 UTC (#649). The three secrets are in and the server function is live since 2026-12-26 (version 11). The check below was done on 2026-12-30 UTC; what it left out waits in `docs/team/native-checks/waiting/`.

- [x] **Ask for an iPhone build** (2026-12-25, issue #615). Done: TestFlight build 131 (2026-12-29) has it.
- [x] **Check it once on your iPhone, before the App Store submission** (2026-12-25, issue #615). Use a throwaway account made with Continue with Apple, never your own:
  1. More → Edit profile → Delete account, type DELETE, tap Delete account. Apple's sheet opens. Close it: nothing is deleted.
  2. Tap Try again and confirm. The welcome screen opens and says nothing about Apple.
  3. iPhone Settings → your name → Sign in with Apple: Decanti is no longer listed.
  4. Continue with Apple again: it offers to share your name and email, as the first time.
  Why: every test so far used a stand-in for Apple; only a phone shows that Apple really removes it.
  **Done 2026-12-30:** Matt was given these steps and said the deletion worked, on build 131. The server answered 200 with no Apple warning, the account is gone, and Continue with Apple made a new one. Matt named nothing that differed, but didn't confirm three parts one by one: closing Apple's sheet (step 1), Decanti gone from the Settings list (step 3) and Apple asking to share the name again (step 4). Those stay in the `615` files in `docs/team/native-checks/waiting/`.
