# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

Grouped by where you do it. Re-checked 2026-12-12: Claude confirmed what it can see (Supabase, PostHog, Codemagic, GitHub) and left the rest for you.

### Supabase dashboard

- [ ] **Make password-reset emails reach users** (2026-12-12, to-do review; merges the custom SMTP and reset-code items from 2026-12-11; `mobile/STORE_RELEASE.md` §3)
  1. In progress: Resend account made and DNS records added for `decantiwine.com`; wait for Resend to show Verified, then under API Keys create a key with Sending access.
  2. In Supabase, go to Authentication, then Emails, then SMTP Settings, and enter: host `smtp.resend.com`, port 465, username `resend`, password the `re_…` key, sender `no-reply@decantiwine.com`, name Decanti. Save. The email limit goes up to 30 an hour by itself. The `info@` mailbox isn't affected.
  3. Under Authentication, then Emails, then Reset Password, paste the template from `mobile/STORE_RELEASE.md` §3 (it shows `{{ .Token }}`, the 6-digit code, and keeps the link). Under Providers, then Email, check Email OTP Length is 6.
  4. Send yourself a reset from the app and check it arrives with a code.
  Why: Supabase's built-in sender only delivers to your Supabase team, so real users' reset emails never arrive, and without the template the app asks for a code the email doesn't contain.

- [ ] **Limit guest sign-ups per IP** (2026-12-12, launch checks PR; anonymous sign-ins turned on 2026-12-12 and RLS reviewed: every table is limited to the user's own rows or their friends', and guests can't send friend requests)
  1. Under Authentication, then Rate Limits, set "Rate limit for anonymous users" to 10 and save. Claude can't see this setting; tick it once done.
  2. Optional: CAPTCHA under Attack Protection needs an app change, so ask Claude first.
  Why: each guest gets 2 free AI scans; a script making endless guests could otherwise run them up.

- [ ] **Check `POSTHOG_KEY` is set for edge functions** (2026-12-12, launch checks PR)
  Under Edge Functions, then Secrets, check `POSTHOG_KEY` is listed. If not, add it with the `phc_…` Project token from PostHog (Settings, Project, General), not a secret API key. Claude can't list secrets, and no server event has reached PostHog yet, so it can't confirm this from there.
  Why: without it, edge-function errors never reach PostHog and the "Edge function failed" alert can't fire.

### Codemagic

- [ ] **Fix the push trigger, then start a new build from `main`** (2026-12-11, simulator screenshots PR; merges the "ship an app build" item)
  1. In Codemagic, open the app, then Settings, then Webhooks, and check a GitHub webhook exists and recent deliveries succeed. If not, copy the URL Codemagic shows and add it in GitHub (repo Settings, Webhooks), or reconnect the repository. Still broken on 2026-12-12: PRs #293–#301 merged today and none started a build.
  2. Start **iOS TestFlight** and **Android Play internal track** on `main` by hand.
  3. When you're happy with a build, submit it for App Store review as usual.
  Why: the current TestFlight build (from #292, 2026-12-12) has the gamification, taste quiz and cellar fixes, but not the release fixes (offline saves, sign-in hardening, transitions) or the button feedback, which need this build.

### Google AI Studio

- [ ] **Decide on Gemini billing before launch** (2026-12-12, to-do review)
  1. In AI Studio, under Usage & Billing, then Rate Limit, check the requests per day for the Flash and Flash-Lite models on the Free tier, and compare them with the app's daily cap of 400 free and guest scans plus Pro scans.
  2. Read Google's Gemini API terms for the Free tier: Google may use free-tier prompts and images to improve its products, and a paid tier doesn't. Decanti sends users' label and menu photos.
  3. If either is a problem, click Set up billing on the key, then under Spend set a monthly spend limit.
  Why: on the Free tier scans start failing once Google's daily limit is hit, and users' photos may be used by Google, which the privacy policy should match.

### Claude Code environment

- [ ] **Save the test account's password as an environment variable** (2026-12-11, test account; not set as of 2026-12-12)
  1. In a Claude Code cloud session, open the environment menu in the session's title bar, choose Edit, and add `DECANTI_TEST_PASSWORD` with the password for testdecanti@gmail.com. A new session picks it up.
  2. If the simulator screenshots should sign in later, add the same variable in Codemagic.
  Why: Claude can then check signed-in screens without the password being pasted into a chat or committed.

### iPhone: on the current TestFlight build (from #292)

- [ ] **Gamification** (2026-12-11, PRs #272, #273, #276), signed in:
  1. Profile, then Badges, then "How badge tiers work": five tiers and the goals.
  2. Passport: the December "Bubbles" challenge shows progress without a Join button.
  3. Log two wines for the same night, answer "Which did you like more?", and check the XP toast after saving.
- [ ] **Taste quiz** (2026-12-11, taste quiz PR): Settings, then Taste quiz. Answer White, Dry, Zesty, Sweet and milky coffee; the result should read as dry whites with dry white grapes. An account that took the old quiz shouldn't show "sweet" unless it picked Sweet.
- [ ] **Cellar and White theme** (2026-12-12, cellar fixes PRs #289–#292), in the White theme:
  1. Scroll the cellar: no dark shade under the status bar.
  2. Open a wine: Edit, Share and Delete have a clear gap above the tab bar; same for Add to cellar and the Pro sheet's button.
  3. Drag the filter chips up and down: the row only scrolls sideways.
  4. Signed in, tap a wine's heart: no points toast.
  5. Phone in dark mode, app on White, force-quit and reopen: light glass tab bar, terracotta selected tab, no black band. Check with Reduce Transparency on and off.
- [ ] **Server-side checks (any build)** (2026-12-12, launch checks and security audit PRs; nothing recorded yet):
  1. Enter a wrong Pro code six times: the sixth says "Too many tries. Try again tomorrow."
  2. With a friend account, unlock a badge: the friend gets "… earned 🍷 First Pour" in the feed and as a push. Then check your profile, friends list and avatar upload still load.
  3. Sign out and tap "Try it first, no account needed": you land in the app as a guest (no guest has signed in yet).
  4. Share a wine and open the link in a private browser window.

### iPhone and Android: on the next build (after the Codemagic item)

- [ ] **Release fixes** (2026-12-12, release plan PR #297; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. Offline saves: sign in, Airplane Mode on, add a wine and delete another, force-quit and reopen: both changes show. Airplane Mode off and reopen: they're in your account.
  2. Google and Apple sign-in still work (no blank page).
  3. More, then any settings page: the More list slides a little left under the new page and back on Back.
  4. Scroll the cellar, switch to Stats and back: same place. Tap Cellar again: scrolls to the top.
  5. Delete a throwaway account with a wine photo: the photo URL no longer opens.
  6. Android: AdMob banners and wine photos still load.
  7. Forgot password (once the Supabase email item is done): the keyboard offers the code from Mail, it fills all six boxes; a wrong code turns them red and shakes.
- [ ] **Button feedback** (2026-12-12, PR #300):
  1. Tap a wine's heart: it pops with a light tap; unfavouriting gives neither.
  2. More, then Push notifications: iOS-style switches; tapping the text or the switch flips it with no blue flash; with "Allow push notifications" off, the others are greyed out.
  3. Social with no friends: Copy link shows "Copied" for about 1.5 seconds and the link pastes.
  Why (both phone groups): haptics, native transitions, offline storage and code autofill only show on a real phone.

## Done

- [x] **Turn on leaked-password protection** (2026-12-11, Supabase security advisor) Confirmed 2026-12-12: the advisor no longer flags it.
- [x] **Read the two new PostHog alerts** (2026-12-12, launch checks PR) Confirmed 2026-12-12: "Error spike: more than 3 errors in an hour" and "Edge function failed" are enabled, checked hourly, email you, and neither is firing.
- [x] **Turn on anonymous sign-ins** (2026-12-12, to-do review) Turned on 2026-12-12; Claude reviewed the RLS policies (guests only see their own data). The Supabase advisor now lists "Anonymous Access Policies" warnings for each table: expected, covered by that review.
- [x] **Merge the iOS simulator screenshots workflow** (2026-12-11, PR #287) Merged 2026-12-12; `ios-sim-screens` is manual only and Claude asks before every run.
- [x] **Ship a TestFlight build with the badge, challenge and comparison XP changes** (2026-12-11, PRs #272, #273, #276) The TestFlight build from #292 (2026-12-12) includes them. App Store submission is part of the Codemagic item.
- [x] **Run the release, security audit and Pro code migrations, and deploy the edge functions** (2026-12-12) Claude applied the migrations and deployed all functions from `main`; `dispatch-notification-push` is version 20 and accepted a test call with the webhook secret.
- [x] **Put a hard limit on Gemini usage** (2026-12-11, reel review) Checked 2026-12-12: Decanti's only Gemini key (`…7hAQ`) is in the AI Studio project `gen-lang-client-0648259307` (also named "WineRankingApp", but not the Cloud project `winerankingapp`), on the Free tier with no billing. Google can't charge for it, and the free limits already stop requests. If billing is ever set up on it, set the per-day quota or a spend limit then (AI Studio, Usage & Billing).

- [x] **Apply the share-links migration** (2026-12-13, security audit). Claude applied `20261127_organic_shares.sql` on 2026-12-12; the `wine_shares` table and `share-cards` bucket now exist. Worth one check: share a wine and open the link in a private browser window.

- [x] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR) `scan_usage_reservations` is applied (both usage tables have `counted`), and both functions were redeployed after it merged.
- [x] **Apply the wine comparisons migration** (2026-12-11, PR #276)
  `wine_compared_with_ids` is applied to production: `wines.compared_with_ids` exists with its 20-item limit, so builds from `main` can save wines.
- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
