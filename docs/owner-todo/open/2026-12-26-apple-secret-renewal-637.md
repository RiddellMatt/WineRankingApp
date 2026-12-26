### Apple sign-in secret for Android and web (#637)

Added 2026-12-26 by the day shift. Supabase's docs say the browser sign-in with Apple needs a generated secret that lasts at most 6 months. Claude can't read the live one or its age, so replace it. Do these in order, at a computer.

- [ ] **Check the Services ID is first in Supabase** (2026-12-26, issue #637). Supabase dashboard → Authentication → Sign In / Providers → Apple → **Client IDs** should read `com.northline.decanti.auth,com.northline.decanti`.
- [ ] **Generate a new secret and paste it** (2026-12-26, issue #637). Don't put the secret or the `.p8` file in the repo or a chat.
  1. In Firefox or Chrome (not Safari), open [Supabase's Apple guide](https://supabase.com/docs/guides/auth/social-login/auth-apple) and find its secret generator.
  2. Give it your Team ID (Apple Developer → Membership details), the Key ID and `.p8` file of your Sign in with Apple key (Apple Developer → Keys), and the Services ID `com.northline.decanti.auth`. If you no longer have the file, create a new key (`mobile/APPLE_SIGN_IN.md`, 1C).
  3. Paste the result into **Secret Key (for OAuth)** and save.
  Why: if the secret expires, Continue with Apple stops working on Android and in the browser, with nothing to warn us. The native iPhone sheet isn't affected.
- [ ] **Test sign-in with Apple in the browser** (2026-12-26, issue #637). On a computer, open `https://wqkllahjpusemdpznxfb.supabase.co/auth/v1/authorize?provider=apple` and sign in. This is the flow Android uses. Landing on decantiwine.com with `access_token=` in the address means it works; `error=` means it doesn't, so tell Claude. Don't copy or share that address. This may create a Decanti account for your Apple ID.
- [ ] **Tell Claude the date you generated the secret** (2026-12-26, issue #637). Claude writes the expiry date in `mobile/APPLE_SIGN_IN.md` and files the dated reminder.
- [ ] **Renew the secret 5 months after the date you generated it** (2026-12-26, issue #637). Same steps as above (`mobile/APPLE_SIGN_IN.md`, 2A). A session swaps this line for a dated one once you report the date.
