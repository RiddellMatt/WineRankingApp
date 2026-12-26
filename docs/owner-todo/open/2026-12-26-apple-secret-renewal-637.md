### Apple sign-in secret for Android and web (#637)

Added 2026-12-26 by the day shift. Supabase's docs say the browser sign-in with Apple needs a generated secret that lasts at most 6 months. Claude can't read the live one or its age, so replace it. Do these in order, at a computer.

- [ ] **Check the bundle ID is second in Supabase's Client IDs** (2026-12-26, issue #637). Supabase dashboard → Authentication → Sign In / Providers → Apple → **Client IDs** should read `com.northline.decanti.auth,com.northline.decanti`. You don't need to check that the first one is right: on 2026-12-26 (17:29 UTC) Claude loaded the public sign-in address, and it sent Apple `com.northline.decanti.auth`. What comes after it can't be seen from outside. If `com.northline.decanti` is missing, add it after the first one, with a comma, and save. If anything else differs, leave it and tell Claude.
- [ ] **Generate a new secret and paste it** (2026-12-26, issue #637). Don't put the secret or the `.p8` file in the repo or a chat.
  1. In Firefox or Chrome (not Safari), open [Supabase's Apple guide](https://supabase.com/docs/guides/auth/social-login/auth-apple) and find its secret generator.
  2. Fill it in: **Account ID** is your Team ID (Apple Developer → Membership details), **Service ID** is `com.northline.decanti.auth`, and the key is the `.p8` file of your Sign in with Apple key (its Key ID is under Apple Developer → Keys, if asked). If you no longer have the file, create a new key (`mobile/APPLE_SIGN_IN.md`, 1C). **Don't revoke the old key** until the new secret passes the test below: other secrets, including the account-deletion ones (#615), may use it.
  3. Note the **Valid until** date the generator shows (180 days ahead).
  4. Paste the result into **Secret Key (for OAuth)** and save. This overwrites the old secret.
  Why: if the secret expires, Continue with Apple stops working on Android and in the browser, with nothing to warn us. The native iPhone sheet isn't affected.
- [ ] **Test sign-in with Apple in the browser** (2026-12-26, issue #637). On a computer, open `https://wqkllahjpusemdpznxfb.supabase.co/auth/v1/authorize?provider=apple` and sign in. This is the flow Android uses. You should end up on decantiwine.com. Go by the message on that page, not the address (the page clears it):
  - **"Your email is confirmed"**: it works. The wording is about email because the page is shared with sign-up emails.
  - **"That link didn't work"**, or an error on Apple's own page: it failed. Check the Account ID, the Service ID, the Key ID if you typed it, and that the `.p8` is your Sign in with Apple key, generate again, paste again and retest. If it fails again, tell Claude. The iPhone's native sign-in sheet keeps working meanwhile.

  This may create a Decanti account for your Apple ID.
- [ ] **Tell Claude the "Valid until" date** (2026-12-26, issue #637). Claude writes it in `mobile/APPLE_SIGN_IN.md` and files the dated reminder.
- [ ] **Renew the secret 5 months after the date you generated it** (2026-12-26, issue #637). Same steps as above (`mobile/APPLE_SIGN_IN.md`, 2A). A session swaps this line for a dated one once you report the date.
