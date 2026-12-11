# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

- [ ] **Apply the wine comparisons migration before the next app build** (2026-12-11, comparison XP PR #276)
  Ask Claude to apply it, or run `supabase/migrations/20261211_wine_compared_with_ids.sql` in the Supabase SQL editor (or `supabase db push`). It adds `wines.compared_with_ids`. Do it before you release any app build made from `main` after PR #276.
  Why: that build saves this column with every wine, so without the migration, saving a wine fails for signed-in users.
- [ ] **Ship an app build with the badge, challenge and comparison XP changes** (2026-12-11, PRs #272, #273, #276)
  After the comparisons migration above, build and submit the iOS app from `main` as usual.
  Why: the new badge goals, Platinum tier, twelve monthly challenges and comparison XP only reach people once they update. Until then, older builds show Platinum badges as Gold.
- [ ] **Check the new gamification on a real iPhone** (2026-12-11, PRs #272, #273, #276)
  On a signed-in TestFlight build:
  1. Open Profile, then Badges, then "How badge tiers work", and check the five tiers and the goals.
  2. Open Passport and check the December "Bubbles" challenge shows progress without a Join button.
  3. Log two wines for the same night, answer "Which did you like more?", and check the XP toast after saving.
  Why: these were only checked in a desktop browser. The XP toast needs a synced account, so it couldn't be seen there.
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

- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
