# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. Tick them off yourself as you go, or move them to Done.

Newest first. Each item says where it came from and why it matters.

## To do

Grouped by where you do it. Re-checked 2026-12-12: Claude confirmed what it can see (Supabase, PostHog, Codemagic, GitHub) and left the rest for you.

### Company and store accounts

- [ ] **Set up Lowcountry Labs LLC and publish Decanti under it** (2026-12-12, legal checklist review, PR #305; name chosen 2026-12-13)
  Goal: neither your name nor your home address on the store pages or the state record. About 3–5 weeks end to end; about $300 to start and $130–$250 a year. Do it in this order, because each step needs the one before.
  1. **Check the name** (10 min, free): search "Lowcountry Labs" in the SC Secretary of State business search (businessfilings.sc.gov). It must not be taken or near-identical.
  2. **Buy the domain** (about $12 a year): lowcountrylabs.com, or .co or .dev if taken. Apple's organisation enrolment wants a public website and an email on the company's own domain.
  3. **Form the LLC with a registered agent** (about $110 state fee plus about $125 a year): Northwest Registered Agent (or similar) files the Articles of Organization with the SC Secretary of State, acts as organizer so your name isn't on the filing, and gives you its South Carolina street address. Check the form before it's filed. Usually approved within a few business days. Ask whether you can also use their address as the business address for the D-U-N-S number and store pages.
  4. **Sign a single-member operating agreement** (free template, 15 min). Banks ask for it.
  5. **Get an EIN** (free, minutes): irs.gov, "Apply for an EIN online", as a one-member LLC. Never pay a website for this. Save the confirmation letter.
  6. **Open a business bank account** with the Articles, the EIN letter and the operating agreement. From now on, app income and costs go through this account only.
  7. **Set up email, phone and a website**: a business email on the domain (Google Workspace, Zoho or iCloud custom domain), a business phone number that isn't your personal one, and a one-page Lowcountry Labs website listing Decanti. Claude can build the page.
  8. **Get a D-U-N-S number** (free, about 1–2 weeks): use Apple's D-U-N-S lookup in the developer account, which links to the free request. The legal name and address must match the Articles exactly.
  9. **Apple: convert to an organisation account**: Apple Developer, then Contact Us, and ask to convert the individual membership to an organisation under Lowcountry Labs LLC (they ask for the D-U-N-S number and your authority to sign for the company). Your apps, TestFlight builds and signing should carry over. Then in App Store Connect, then Business: update the tax form (W-9 with the EIN) and the bank account, and set the EU **trader status** with the business address, phone and email.
  10. **Google Play**: an organisation developer account under Lowcountry Labs LLC (it needs the D-U-N-S number too). If the Play app already exists on your personal account, transfer it; otherwise create it under the new account. Payments profile: business, with the EIN and business bank.
  11. **Update the other services** to the company's details: AdMob payments profile, RevenueCat, and anything you pay for (Supabase, Codemagic, domain) on a business card if you get one.
  12. **City of Charleston business license**, if you're inside city limits (or your county's, if not): even a home-based business usually needs one. It's renewed yearly.
  13. **Tell Claude when the LLC is approved**, and it'll add "Lowcountry Labs LLC" and the business email to the terms and privacy pages (no address needed there). The bundle ID `com.northline.decanti` stays: it can't change, and users never see it.
  Ongoing: renew the registered agent and city license each year. SC has no annual report fee for an ordinary LLC. The LLC's profit goes on your own federal and SC returns (Schedule C). Federal BOI reports no longer apply to US-formed companies.
  Why: this keeps your name and home address off the store pages and state records, and keeps the app's money and legal risk separate from yours. It's easiest before launch, while there's little to move, and the EU App Store won't offer the app without the trader details. Not legal or tax advice; a short call with a local accountant before you file is worth it.

### Apple Developer, Xcode and Codemagic

- [ ] **Set up the home-screen widget** (2026-12-12, phase 2 features PR #302)
  Follow `mobile/WIDGET_SETUP.md`: create the App Group and the widget's App ID in Apple Developer, add the Widget Extension target in Xcode with the ready-made `ios/DecantiWidget/DecantiWidget.swift`, and add its provisioning profile in Codemagic. Then tell Claude, who adds the small native piece that feeds it.
  Why: a widget needs a new signed app extension and an App Group, which only the account owner can create; adding them from code alone would break TestFlight signing.

### Claude Code environment

- [ ] **Save the test account's password as an environment variable** (2026-12-11, test account; not set as of 2026-12-12)
  1. ~~Add `DECANTI_TEST_PASSWORD` to the WineRankingApp environment.~~ Saved 2026-12-12 (Claude saw the variable on the environment). Left: in the next new session, ask Claude to sign in as the test account to confirm the password works.
  2. If the simulator screenshots should sign in later, add the same variable in Codemagic.
  Why: Claude can then check signed-in screens without the password being pasted into a chat or committed.

### iPhone: on any TestFlight build from #292 on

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
  5. Password reset email: tap Forgot password? with your email. An email from Decanti should arrive (check spam the first time) with a 6-digit code.

### iPhone and Android: on the TestFlight build from #301 (started 2026-12-12)

The iOS build from #301 finished and uploaded to TestFlight on 2026-12-12. Android hasn't been built: ask Claude when you want it. You start builds by asking; automatic builds on push are off by choice. When you're happy with a build, submit it for App Store review.

- [ ] **Release fixes** (2026-12-12, release plan PR #297; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. Offline saves: sign in, Airplane Mode on, add a wine and delete another, force-quit and reopen: both changes show. Airplane Mode off and reopen: they're in your account.
  2. Google and Apple sign-in still work (no blank page).
  3. More, then any settings page: the More list slides a little left under the new page and back on Back.
  4. Scroll the cellar, switch to Stats and back: same place. Tap Cellar again: scrolls to the top.
  5. Delete a throwaway account with a wine photo: the photo URL no longer opens.
  6. Android: AdMob banners and wine photos still load.
  7. Forgot password: the keyboard offers the code from Mail, it fills all six boxes; a wrong code turns them red and shakes.
- [ ] **Button feedback** (2026-12-12, PR #300):
  1. Tap a wine's heart: it pops with a light tap; unfavouriting gives neither.
  2. More, then Push notifications: iOS-style switches; tapping the text or the switch flips it with no blue flash; with "Allow push notifications" off, the others are greyed out.
  3. Social with no friends: Copy link shows "Copied" for about 1.5 seconds and the link pastes.
  Why (both phone groups): haptics, native transitions, offline storage and code autofill only show on a real phone.

### iPhone: on a build from after PR #302

The build started 2026-12-12 at 21:37 UTC is from #301, so these need the next build: ask Claude to start one. Claude also applies the phase 2 migrations, deploys `register-push-token`, `send-dinner-nudges` and `top-list`, and sets up the Friday cron job.

- [ ] **Phase 2 features** (2026-12-12, PR #302; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. **How was it?** Scan a wine list and save a wine to Want to try. Allow notifications if asked. The next morning at 10 a "How was it?" notification should arrive; tapping it opens the form to log and rate that wine. To test sooner, set the phone's clock forward a day.
  2. **Friday dinner reminder:** More, then Push notifications: turn on "Friday dinner reminder" and save. On Friday at 6pm local time a push should arrive; tapping it opens the Add tab.
  3. **Siri:** say "Hey Siri, scan a wine list in Decanti", or find "Scan Wine List" in the Shortcuts app. Decanti should open on the Add tab.
  4. **Swipe-back:** on a settings page, drag from the left edge slowly: the page follows your finger. Let go early and it springs back; go past about a third, or flick, and it goes back.
  5. **Wine details (iOS 18+):** tap a wine: its card should grow into the details sheet. Closing still slides the sheet down.
  6. **Pick 3 wines:** on a fresh account with an empty cellar, tap "Pick 3 wines you've loved", pick three, score them and add them.
  7. **Share my top 10:** under the tried list, tap "Share my top …" and open the link on another phone: a page with the list and download buttons.
  8. On an iPhone SE, the cellar should show the first two wines without scrolling.
  Why: notifications, Siri, gestures and the card animation only run on a real phone. The Friday push is off unless someone turns it on, because Apple treats it as a promotion.

## Parked

- [ ] **Decide on Gemini billing before launch** (2026-12-12, to-do review; parked by you 2026-12-12)
  1. In AI Studio, under Usage & Billing, then Rate Limit, check the requests per day for the Flash and Flash-Lite models on the Free tier, and compare them with the app's daily cap of 400 free and guest scans plus Pro scans.
  2. Read Google's Gemini API terms for the Free tier: Google may use free-tier prompts and images to improve its products, and a paid tier doesn't. Decanti sends users' label and menu photos.
  3. If either is a problem, click Set up billing on the key, then under Spend set a monthly spend limit.
  Why: on the Free tier scans start failing once Google's daily limit is hit, and users' photos may be used by Google, which the privacy policy should match.

## Done

- [x] **Make password-reset emails reach users** (2026-12-12, to-do review) Custom SMTP through Resend is on: the auth logs show the email limit going from 2 to 30 an hour at 21:30 UTC. Reset template and OTP length done by you. The first real send is in the iPhone checks.
- [x] **Fix Codemagic's push trigger** (2026-12-11) Not wanted: you'd rather ask Claude to start builds, which it does through the Codemagic API.
- [x] **Limit guest sign-ups per IP** (2026-12-12, launch checks PR) You set "Rate limit for anonymous users" to 10 on 2026-12-12.
- [x] **Check `POSTHOG_KEY` is set for edge functions** (2026-12-12, launch checks PR) You confirmed it on 2026-12-12. The first server error or trial event will show it working in PostHog.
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
