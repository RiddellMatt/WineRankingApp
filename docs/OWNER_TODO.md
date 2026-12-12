# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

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
  1. Review the PR: `ios-sim-screens` in `codemagic.yaml` is manual only, capped at 20 minutes, about 8–12 build minutes a run. Merge it if you're happy with that. Claude asks before every run.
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
- [ ] **Put a hard limit on Gemini usage** (2026-12-11, reel review)
  In Google Cloud console, go to APIs & Services, then Generative Language API, then Quotas, and lower requests per day to a level you're happy to pay for. A budget alert only emails you; it doesn't stop the spending.
  Why: a bug or an abused key would otherwise run up the bill until someone notices.
- [ ] **Turn on leaked-password protection** (2026-12-11, Supabase security advisor)
  In the Supabase dashboard, go to Authentication, then the password security settings, and turn on the check against leaked passwords (HaveIBeenPwned).
  Why: it stops people signing up with passwords already exposed in data breaches.

## Done

- [x] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR) `scan_usage_reservations` is applied (both usage tables have `counted`), and both functions were redeployed after it merged.
- [x] **Apply the wine comparisons migration** (2026-12-11, PR #276)
  `wine_compared_with_ids` is applied to production: `wines.compared_with_ids` exists with its 20-item limit, so builds from `main` can save wines.
- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
