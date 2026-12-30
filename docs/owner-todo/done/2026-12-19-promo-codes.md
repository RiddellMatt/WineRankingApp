### Promo codes

- [x] **Move promo codes into the capped table, then deploy redeem-pro** (2026-12-19, promo code cap PR). Steps 1 to 3 are done; step 4 is yours.
  1. ~~Apply migration `20261220_promo_code_caps.sql`~~ Done 2026-12-19: Claude applied it with your OK. The tables are empty, and signed-in users can't read them.
  2. ~~Add the current codes~~ Done 2026-12-19: a one-off function copied the 1 code in `PRO_UNLOCK_CODES` server-side with a cap of 50 and no expiry, so it was never shown in chat. To add more later: `insert into promo_codes (code, max_redemptions, expires_at, note) values ('FRIENDS2027', 50, '2027-03-31', 'friends and family');` (null = no cap or no expiry; stored upper case). To switch one off: `update promo_codes set active = false where code = '...';`
  3. ~~Deploy `redeem-pro`~~ Done 2026-12-19 (version 31, with your OK). A request without a session gets the function's own "Invalid session" error. Tried signed in the same day, from the free test account: five wrong codes each returned "That code is not valid.", the sixth "Too many tries. Try again tomorrow." The real code wasn't tried; `redeemed_count` is still 0 of 50.
  4. Once it's live, in Supabase → Edge Functions: delete the `PRO_UNLOCK_CODES` secret, and delete the retired `import-promo-codes` function (it only returns 410 now).
  Why: any current code unlocks Pro for unlimited accounts, so one public post gives Pro away for good.
  **Done 2026-12-29:** Matt deleted the secret and the function. The live function list no longer has `import-promo-codes`; the secret's deletion is on Matt's word.
