### Security documents (#594)

Added 2026-12-24 by the night shift. The five pages are in `docs/security/`; start with its `README.md`.

- [ ] **Read and sign the launch checklist** (2026-12-24, issue #594 pull request). About 20 minutes, before the release build.
  1. Open https://github.com/RiddellMatt/WineRankingApp/blob/main/docs/security/5-launch-checklist.md and read it, then any of the other four pages you want.
  2. Tell Claude in chat "signed", with the open items you accept for launch. Claude fills in the sign-off line with your name and the date.
  Why: it records what you knew was open when Decanti went public.
- [ ] **Decide on an outside penetration test** (2026-12-24, issue #594 pull request). Reply in chat: "after launch" (recommended, once there are real users and revenue), "before launch", or "no".
  Why: every check so far is our own. An independent company costs money and finds more when the app is settled and has something to protect.
- [ ] **Read the settings Claude can't see** (2026-12-24, issue #594 pull request). About 15 minutes. Change nothing; send Claude the values or screenshots, never a secret itself.
  1. Supabase → Authentication → Sign In / Providers → Email: shortest password, "Confirm email", and how long the email code works.
  2. Supabase → Authentication → Rate Limits: every number. Then Sessions: time limits. Then Multi-Factor. Then Attack Protection: CAPTCHA.
  3. Supabase → Authentication → JWT settings: how long an access token lasts.
  4. Supabase → Edge Functions → Secrets: the names only, and whether `FREE_SCAN_DAILY_CAP` is there.
  5. Supabase → Database → Backups: how many days are kept.
  6. RevenueCat → Integrations → Webhooks: that an Authorization header is set (yes or no).
  7. Codemagic → the app → Environment variables: the names in `decanti_env`.
  8. App Store Connect → Decanti → App Privacy: what is filled in today, and under Pricing and Availability, which countries.
  The AI scan tier has its own item (issue #597), and the ad consent messages are in [Google's ad consent messages](#googles-ad-consent-messages-558).
  Why: the security pages say "not checked" for each of these.
- [ ] **Decide the 13 privacy mismatches** (2026-12-24, issue #594 pull request). Open https://github.com/RiddellMatt/WineRankingApp/blob/main/docs/security/6-privacy-mismatches.md#mismatches-for-matt and tell Claude "fix them all", or which to leave.
  1. Claude then changes the privacy policy, the delete-account page, the iPhone privacy manifest and the planned answers in their own pull request.
  2. When you fill in App Privacy in App Store Connect, use the corrected answers ([Privacy manifest](#privacy-manifest)).
  Why: Apple compares the answers with what the app does, and the policy is a public promise.
