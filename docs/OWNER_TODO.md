# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

- [ ] **Publish Decanti under a company, not your name** (2026-12-12, legal checklist review, PR #305)
  You want neither your name nor your home address public. With paid Pro and ads, Apple shows a "trader" address, phone and email on the EU App Store page (Digital Services Act), Google Play shows the developer's name and address once you sell in-app purchases, and an individual Apple account lists your legal name as the seller everywhere. Only a company avoids all of that.
  1. **Pick the name.** It's the small-print seller, not marketing: "Decanti LLC" (or Ltd) is simplest. Check it's free with your state or country's business registry. You don't need "Northline": `com.northline.decanti` is a permanent ID users never see.
  2. **Form the company in South Carolina** (you live there, so forming elsewhere would mean registering in SC as well). File Articles of Organization online with the SC Secretary of State: $110, usually approved in a few business days. Use a commercial registered agent (about $50–$150 a year) and have it, or a formation service, sign as organizer, so its name and address are on the public record instead of yours; check the filed form before submitting. SC has no yearly annual-report fee for an ordinary LLC. Also check whether your city or county needs a local business license for a home business.
  3. **Get a business address and phone** for the store pages: the registered agent's address or a virtual office (Apple and Google verify it; a plain PO box may be refused), and a business number such as a Google Voice line.
  4. **Get a free D-U-N-S number** for the company (Apple's lookup tool in the developer account links to the request form). It can take a week or two.
  5. **Apple:** ask Apple Developer Support to convert the individual account to an organisation account under the company. Then App Store Connect, then Business: set the DSA trader status with the company's address, phone and email.
  6. **Google Play:** create or convert to an organisation account under the company, and use the company's payments profile.
  7. **Bank and tax:** open a business bank account and point Apple and Google payouts at it.
  8. Tell Claude the company name and contact email, and it'll add them to the terms and privacy pages (no address needed there).
  Why: this keeps your name and home address off the store pages. It's easiest before launch: the account change goes through Apple support, and the EU App Store won't offer the app without a trader declaration. Not legal advice; check the details for your country with an accountant or formation service.

- [ ] **Check the phase 2 features on a phone** (2026-12-12, phase 2 features PR #302; plan in `docs/DEVELOPMENT_PLAN.md`)
  Claude applies the three new migrations, deploys `register-push-token`, `send-dinner-nudges` and `top-list`, and sets up the Friday cron job once the PR is merged. Then, on a TestFlight build:
  1. **How was it?** Scan a wine list and save a wine to Want to try. Allow notifications if asked. The next morning at 10 a "How was it?" notification should arrive; tapping it opens the form to log and rate that wine. To test sooner, set the phone's clock forward a day.
  2. **Friday dinner reminder:** More, then Push notifications: turn on "Friday dinner reminder" and save. On Friday at 6pm local time a push should arrive; tapping it opens the Add tab.
  3. **Siri:** say "Hey Siri, scan a wine list in Decanti", or find "Scan Wine List" in the Shortcuts app. Decanti should open on the Add tab.
  4. **Swipe-back:** on a settings page, drag from the left edge slowly: the page follows your finger. Let go early and it springs back; go past about a third, or flick, and it goes back.
  5. **Wine details (iOS 18+):** tap a wine: its card should grow into the details sheet. Closing still slides the sheet down.
  6. **Pick 3 wines:** on a fresh account with an empty cellar, tap "Pick 3 wines you've loved", pick three, score them and add them.
  7. **Share my top 10:** under the tried list, tap "Share my top …" and open the link on another phone: a page with the list and download buttons.
  8. On an iPhone SE, the cellar should show the first two wines without scrolling.
  Why: notifications, Siri, gestures and the card animation only run on a real phone. The Friday push is off unless someone turns it on, because Apple treats it as a promotion.

- [ ] **Set up the home-screen widget** (2026-12-12, phase 2 features PR #302)
  Follow `mobile/WIDGET_SETUP.md`: create the App Group and the widget's App ID in Apple Developer, add the Widget Extension target in Xcode with the ready-made `ios/DecantiWidget/DecantiWidget.swift`, and add its provisioning profile in Codemagic. Then tell Claude, who adds the small native piece that feeds it.
  Why: a widget needs a new signed app extension and an App Group, which only the account owner can create; adding them from code alone would break TestFlight signing.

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
  4. On a TestFlight build (Codemagic runs `npx cap sync` itself, so the changed Capacitor config is picked up):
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
  1. In the Supabase dashboard, go to Authentication, then Rate Limits, and set anonymous sign-ins per hour per IP to a low number, such as 10.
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

- [x] **Apply the share-links migration** (2026-12-13, security audit). Claude applied `20261127_organic_shares.sql` on 2026-12-12; the `wine_shares` table and `share-cards` bucket now exist. Worth one check: share a wine and open the link in a private browser window.

- [x] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR) `scan_usage_reservations` is applied (both usage tables have `counted`), and both functions were redeployed after it merged.
- [x] **Apply the wine comparisons migration** (2026-12-11, PR #276)
  `wine_compared_with_ids` is applied to production: `wines.compared_with_ids` exists with its 20-item limit, so builds from `main` can save wines.
- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
