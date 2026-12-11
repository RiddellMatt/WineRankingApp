# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

- [ ] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR)
  Once the PR is merged: in the Supabase dashboard, run `supabase/migrations/20261212_scan_usage_reservations.sql` in the SQL editor (or `supabase db push`). Then deploy both functions (`supabase functions deploy scan-menu scan-label`). Keep this order: the new functions need the `counted` column.
  Why: until then, parallel requests can get past the scan quota, and failed scans can be retried without limit, each one a paid Gemini call.
- [ ] **Put a hard limit on Gemini usage** (2026-12-11, reel review)
  In Google Cloud console, go to APIs & Services, then Generative Language API, then Quotas, and lower requests per day to a level you're happy to pay for. A budget alert only emails you; it doesn't stop the spending.
  Why: a bug or an abused key would otherwise run up the bill until someone notices.
- [ ] **Turn on leaked-password protection** (2026-12-11, Supabase security advisor)
  In the Supabase dashboard, go to Authentication, then the password security settings, and turn on the check against leaked passwords (HaveIBeenPwned).
  Why: it stops people signing up with passwords already exposed in data breaches.

## Done

Nothing yet.
