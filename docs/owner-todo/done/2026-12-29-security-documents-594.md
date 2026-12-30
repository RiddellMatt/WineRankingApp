### Security settings Claude couldn't see (#594)

- [x] **Read the settings Claude can't see** (2026-12-24, issue #594 pull request). About 15 minutes. Change nothing; send Claude the values or screenshots, never a secret itself.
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
  **Done 2026-12-29:** Matt sent every value, and they go into `docs/security/` in their own pull request. Matt also raised two limits (emails to 100 an hour, new guests to 30 an hour) and set the App Store to the United States only.
