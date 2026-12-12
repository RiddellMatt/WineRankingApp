# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

- [ ] **Decide on Gemini billing before launch** (2026-12-12, to-do review)
  1. In AI Studio, under Usage & Billing, then Rate Limit, check the requests per day for the Flash and Flash-Lite models on the Free tier, and compare them with the app's daily cap of 400 free and guest scans plus Pro scans.
  2. Read Google's Gemini API terms for the Free tier: Google may use free-tier prompts and images to improve its products, and a paid tier doesn't. Decanti sends users' label and menu photos.
  3. If either is a problem, click Set up billing on the key, then under Spend set a monthly spend limit.
  Why: on the Free tier scans start failing once Google's daily limit is hit, and users' photos may be used by Google, which the privacy policy should match.

- [ ] **Turn on anonymous sign-ins so guest mode works** (2026-12-12, to-do review)
  1. ~~Turn on **Allow anonymous sign-ins**.~~ Done 2026-12-12. Claude reviewed the RLS policies afterwards: every table is limited to the user's own rows or their friends', and guests can't send friend requests (a restrictive policy), so guests only see their own data.
  2. Then do the rate-limit item below: the "Rate limit for anonymous users" row stays greyed out until this is on.
  3. On a phone, sign out and tap "Try it first, no account needed": you should land in the app as a guest.
  Why: the app's guest button calls Supabase's anonymous sign-in, but the project has never had an anonymous user and the rate-limit row for them is locked, so the button most likely shows an error.

- [ ] **Set up custom SMTP so auth emails reach users** (2026-12-12, to-do review; `mobile/STORE_RELEASE.md` §3 step 1)
  1. Create an account with an email provider (Resend is the simplest; Postmark and AWS SES also work), verify the `decantiwine.com` domain there, and create SMTP credentials. In progress 2026-12-12: Resend account made, DNS records added, waiting for Resend to show Verified. Then create a Sending-access API key. Supabase values: host `smtp.resend.com`, port 465, username `resend`, password the `re_…` key, sender `no-reply@decantiwine.com`, name Decanti. The `info@` mailbox isn't affected.
  2. In the Supabase dashboard, go to Authentication, then Emails, then SMTP Settings, turn on custom SMTP and enter the host, port, user, password and a sender such as `no-reply@decantiwine.com`.
  3. Under Authentication, then Rate Limits, raise "Rate limit for sending emails" from 2 to about 30 an hour (it unlocks once SMTP is set).
  4. Send yourself a password reset from the app and check it arrives.
  Why: the Rate Limits page shows emails capped at 2 an hour and the per-user interval locked, which means Supabase's built-in sender is in use: it only delivers to members of your Supabase team, so real users' reset emails never arrive.

- [ ] **Check the new button feedback on a phone** (2026-12-12, reel review: button feedback PR)
  On a TestFlight build:
  1. In the cellar, tap a wine's heart: it should pop and you should feel a light tap. Tapping it again to unfavourite gives no pop and no tap.
  2. More, then Push notifications: the rows now have iOS-style switches. Tap a row's text and its switch: both should flip it, with no blue tap flash or focus ring. With "Allow push notifications" off, the other switches should be greyed out and not respond.
  3. Social with no friends yet: tap Copy link. It should show a check and "Copied" for about a second and a half, then go back, and the link should paste.
  Why: haptics and native tap behaviour only show on a real iPhone; the browser checks can't cover them.

- [ ] **Deploy the release fixes and check them on a phone** (2026-12-12, development plan PR; plan in `docs/DEVELOPMENT_PLAN.md`)
  1. ~~Run the migrations.~~ Done 2026-12-12: Claude applied the share-links, Pro-code, security-audit and release-hardening migrations to the live project.
  2. ~~Deploy `delete-account`, `scan-menu` and `scan-label`.~~ Done 2026-12-12 (Claude deployed them from `main`).
  3. Optional: under Edge Functions, then Secrets, set `FREE_SCAN_DAILY_CAP` to change the daily limit on free and guest AI scans across everyone (default 400). When it's reached, free scans say "busy, try again in a few hours", and the "Edge function failed" alert emails you.
  4. Build with `npm run cap:sync` (the Capacitor config changed), then on a TestFlight build:
     - **Offline saves:** sign in, turn on Airplane Mode, add a wine and delete another, then force-quit and reopen. Both changes should still show. Turn Airplane Mode off and reopen the app: they should be in your account (check on a second device or in Supabase).
     - **Sign-in:** Google and Apple sign-in still work. The app no longer lets Google or Supabase pages load inside it, so a problem here would show as a blank page.
     - **Transitions:** More, then any settings page: the More list should slide a little to the left under the new page, then slide back on Back. On iOS 17 or older, the page slides in over the background instead.
     - **Tabs:** scroll the cellar, switch to Stats and back: you're where you left off. Tap Cellar again: it scrolls to the top.
     - **Delete account:** on a test account with a wine photo, delete the account, then check the photo URL no longer opens.
  5. On Android, check AdMob banners and wine photos still load (mixed content is now off).
  Why: these fix lost offline saves, photos left public after account deletion, and an open-ended AI scan bill. They only take effect once deployed, and the native and offline parts can only be checked on a phone.

- [ ] **Apply the security audit fixes and redeploy push** (2026-12-13, security audit PR; details in `docs/SECURITY_AUDIT.md`)
  1. ~~Check `PUSH_DISPATCH_SECRET` matches the webhook.~~ Confirmed 2026-12-12: after redeploying, a test call with the webhook's header was accepted.
  2. ~~Run `20261213_security_audit_fixes.sql`.~~ Done 2026-12-12 (Claude applied it). Step 1 matters now: deploy push soon so the webhook secret check and the database guard are both live.
  3. ~~Deploy `dispatch-notification-push`.~~ Done 2026-12-12 (version 20).
  4. To check it works: on a test account with a friend, unlock a badge and check the friend still gets "… earned 🍷 First Pour" in the feed and as a push. Then open the app and check your profile, friends list and avatar upload still load.
  Why: until it's applied, a script can push any text to all its friends, a friend request reveals private profile fields, and anyone can host any file in your public buckets.

- [ ] **Apply the Pro code limit and deploy the edge functions** (2026-12-12, reel review: launch checks PR)
  1. ~~Run `20261212_pro_code_attempts.sql`.~~ Done 2026-12-12 (Claude applied it).
  2. Under Edge Functions, then Secrets, check `POSTHOG_KEY` is set (the same `phc_…` key as the app). Without it, server errors aren't sent and the "Edge function failed" alert never fires.
  3. ~~Deploy every function this PR touched.~~ Done 2026-12-12: Claude deployed all ten from `main`, and each one starts and answers.
  4. To check it works: in the app, enter a wrong Pro code six times. The sixth should say "Too many tries. Try again tomorrow."
  Why: until this is deployed, the code guessing limit isn't on and edge-function failures still only go to the Supabase logs, which nobody watches.

- [ ] **Limit anonymous sign-ups per IP** (2026-12-12, reel review: launch checks PR)
  1. First turn on anonymous sign-ins (item above). Then in the Supabase dashboard, go to Authentication, then Rate Limits, find the row "Rate limit for anonymous users" (per hour, per IP; default 30) and set it to a low number, such as 10. Don't use the "Web3 sign-ups and sign-ins" row: it also shows 30 but is locked because Web3 sign-in isn't on, and Decanti doesn't use it.
  2. Optional: under Authentication, then Attack Protection, turn on CAPTCHA (Turnstile or hCaptcha). The app would need a small change to send the token, so ask Claude first. Since 2026-12-12 the scan functions also cap free and guest scans across everyone per day (item above), so this is a second layer rather than the only one.
  Why: each guest gets 2 free AI scans. A script making endless guest accounts could get around the per-account scan caps and run up the Gemini bill.

- [ ] **Read the two new PostHog alerts** (2026-12-12, reel review: launch checks PR)
  Claude created two alerts, checked hourly, that email you: "Error spike: more than 3 errors in an hour" and "Edge function failed" (any server error). Find them under Alerts in PostHog. If the emails get noisy, raise the threshold there rather than turning them off. To get them in Slack as well, open an alert and add Slack as a destination.
  Why: until now errors were recorded but nobody was told, so you'd only hear about a broken scan from a review.

- [ ] **Check the cellar fixes on a real iPhone** (2026-12-12, cellar page fixes PR)
  On a TestFlight build, in the White theme:
  1. Scroll the cellar and check the dark shade at the top under the status bar is gone (it was iOS 26's scroll edge effect, turned off in `DecantiBridgeViewController.swift`).
  2. Tap a wine and check Edit, Share and Delete have a clear gap above the tab bar. Check Add to cellar in the Add wine sheet and the Pro sheet's button the same way.
  3. Drag the filter chips up and down: the row should only scroll sideways.
  4. Signed in, tap the heart on a wine and check no points toast shows (it showed +144 before).
  5. Set your phone to dark mode and the app to White (More, then Theme), then close the app fully and reopen it: the tab bar should be light glass with the selected tab in terracotta, and the wine list should run on underneath it with no black band. Check it with Settings, Accessibility, Display & Text Size, Reduce Transparency on (as it is on your iPhone 14 Pro) and off.
  Why: the edge effect, the native tab bar and the points toast for a signed-in account only show on a phone, so they were checked in code and a desktop browser only.

- [ ] **Save the test account's password as an environment variable** (2026-12-11, test account)
  1. In a Claude Code cloud session, open the cloud environment menu in the session's title bar, choose Edit, and add an environment variable `DECANTI_TEST_PASSWORD` with the password for testdecanti@gmail.com. A new session picks it up.
  2. If the simulator screenshots should sign in later, add the same variable in Codemagic too.
  Why: Claude can then sign in as the test account in future sessions without the password ever being pasted into a chat or committed.

- [ ] **Sign off on the iOS simulator screenshots workflow, then reconnect Codemagic's push trigger** (2026-12-11, simulator screenshots PR)
  1. ~~Review and merge the PR.~~ Done: `ios-sim-screens` is in `codemagic.yaml` on `main` (confirmed 2026-12-12). Manual only, about 8–12 build minutes a run; Claude asks before every run.
  2. In Codemagic, open the app, then Settings, then Webhooks, and check a GitHub webhook exists and recent deliveries succeed. If not, add it (Codemagic shows the URL), or reconnect the repository.
  Why: the screenshots let Claude check screens in the real iOS engine without your phone. Separately, no build has started on a push to `main` since PR #269; today's TestFlight build was started by hand.

- [ ] **Take the reworked taste quiz on the next build** (2026-12-11, taste quiz sweetness PR)
  On a TestFlight build, go to Settings, then Taste quiz. Answer as a dry-white drinker: White, Dry, Zesty, Sweet and milky coffee. Check the result reads as dry whites (for example "Light, dry whites") and the suggested grapes are dry whites. Also check that an account which took the old quiz no longer shows "sweet" unless it picked Sweet.
  Why: the result screen and saved profiles were checked only in tests and a desktop browser.

- [ ] **Add the reset code to the Reset Password email** (2026-12-11, reset code PR)
  1. In the Supabase dashboard, go to Authentication, then Emails, then Reset Password, and paste the template from `mobile/STORE_RELEASE.md` §3. It shows `{{ .Token }}` (the code) and keeps the link.
  2. Under Authentication, then Providers, then Email, check Email OTP Length is 6.
  3. On a TestFlight build: Forgot password?, enter your email, then check the keyboard offers the code from Mail, it fills all six boxes and goes straight to choosing a new password. Also type a wrong code once and check the boxes turn red and shake.
  Why: until the template shows the code, the app asks for a code the email doesn't contain (the link still works). iOS code autofill can only be checked on a real phone.

- [ ] **Ship an app build with the badge, challenge and comparison XP changes** (2026-12-11, PRs #272, #273, #276)
  Build and submit the iOS app from `main` as usual. The database changes it needs are already live.
  Why: the new badge goals, Platinum tier, twelve monthly challenges and comparison XP only reach people once they update. Until then, older builds show Platinum badges as Gold.
- [ ] **Check the new gamification on a real iPhone** (2026-12-11, PRs #272, #273, #276)
  On a signed-in TestFlight build:
  1. Open Profile, then Badges, then "How badge tiers work", and check the five tiers and the goals.
  2. Open Passport and check the December "Bubbles" challenge shows progress without a Join button.
  3. Log two wines for the same night, answer "Which did you like more?", and check the XP toast after saving.
  Why: these were only checked in a desktop browser. The XP toast needs a synced account, so it couldn't be seen there.
- [ ] **Turn on leaked-password protection** (2026-12-11, Supabase security advisor; still off when re-checked 2026-12-12)
  In the Supabase dashboard, go to Authentication, then the password security settings, and turn on the check against leaked passwords (HaveIBeenPwned).
  Why: it stops people signing up with passwords already exposed in data breaches.

## Done

- [x] **Put a hard limit on Gemini usage** (2026-12-11, reel review) Checked 2026-12-12: Decanti's only Gemini key (`…7hAQ`) is in the AI Studio project `gen-lang-client-0648259307` (also named "WineRankingApp", but not the Cloud project `winerankingapp`), on the Free tier with no billing. Google can't charge for it, and the free limits already stop requests. If billing is ever set up on it, set the per-day quota or a spend limit then (AI Studio, Usage & Billing).

- [x] **Apply the share-links migration** (2026-12-13, security audit). Claude applied `20261127_organic_shares.sql` on 2026-12-12; the `wine_shares` table and `share-cards` bucket now exist. Worth one check: share a wine and open the link in a private browser window.

- [x] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR) `scan_usage_reservations` is applied (both usage tables have `counted`), and both functions were redeployed after it merged.
- [x] **Apply the wine comparisons migration** (2026-12-11, PR #276)
  `wine_compared_with_ids` is applied to production: `wines.compared_with_ids` exists with its 20-item limit, so builds from `main` can save wines.
- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
