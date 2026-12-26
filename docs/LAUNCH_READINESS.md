# Decanti 1.0 launch readiness — December 10, 2026

I checked the code against `mobile/RELEASE_CHECKLIST.md`, `mobile/STORE_RELEASE.md` and `docs/DESIGN_REVIEW.md`. I also ran the app at iPhone 14 size, signed out, signed in as a free account, and signed in as Pro. I captured every main screen in both the Red and White themes.

**How the screenshots were made.** The app ran in a browser against a stand-in backend with sample wines, friends and menu results. A browser can't show what only a phone shows: StoreKit prices, the native iOS tab bar, AdMob banners, the camera and push. Those still need the device pass in group (b).

**Verdict.** After this PR, no code problems block submission. What remains is setup work only you can do (group b), plus one launch-day change once Apple gives you the app's ID. Typecheck, lint (0 errors) and all 228 tests pass.

---

## (a) Code gaps

Ranked by launch risk, highest first.

### Fixed in this PR

| # | Problem | Why it mattered | Fix |
|---|---|---|---|
| 1 | Menu scan said "In your cellar — you rated it 9.5" for a **different producer's** wine. A cellar wine whose name and winery share a word (Barolo Cannubi by Marchesi di Barolo) counted that word twice, so any menu line saying just "Barolo" passed the two-word match | Menu scan is the headline feature. A wrong "you rated it" claim is the fastest way to lose trust in it | Each word counts once. Regression test added (`scripts/shelf-scan.test.ts`) |
| 2 | Manage subscription had its own Yearly and Monthly buttons with a price but no renewal terms. Every other purchase goes through the Pro sheet, which shows price, trial and terms | Apple's guideline 3.1.2 wants the price, period and renewal terms next to any buy button. Two purchase screens meant two to keep compliant | The page now shows your plan and one **See plans** button, which opens the Pro sheet. Restore, promo code and legal links stay |
| 3 | Free accounts saw "4 AI scans left **this month**" after a menu scan. Free scans are a one-time allowance; only Pro's reset monthly | It promised something the server won't give. People who wait for a reset that never comes write 1-star reviews | Reads "4 free AI scans left"; Pro keeps "this month" |
| 4 | A settings page opened at the scroll position of the list above it, so Manage subscription could open with its back button off screen | It looked broken on the first tap | Each settings page opens at the top |
| 5 | `app-ads.txt` was missing from decantiwine.com | AdMob checks it against the developer website on the store listing and can limit ad fill without it | Added `public/app-ads.txt`; steps in `mobile/ADMOB_SETUP.md` |
| 6 | Two colour tokens were used but never defined (`--radius-md`, `--surface-2`). Four places hard-coded the red accent | Square corners on the profile milestone strip; red highlights in the White theme | Theme tokens used throughout |
| 7 | "You average 8.8/10 across 1 Sauvignon Blanc wine" | Awkward copy on the main results screen | "You rated a Sauvignon Blanc 8.75/10" |

### Still open

| # | Problem | Risk | What to do |
|---|---|---|---|
| 8 | **Store links are off until launch.** Both listing URLs are in `src/brand.ts` (issue #322), but `APP_STORE_LIVE` and `PLAY_STORE_LIVE` are `false`, so the landing page says "Coming soon" and share pages and invites show no store button | **High on launch day**, none before | The day each listing is live, tell me; I flip its switch and copy the URL into the site pages. Then redeploy the site (steps in `docs/OWNER_TODO.md`, Launch day) |
| 9 | **On-device OCR downloads its engine from cdn.jsdelivr.net** (`src/scanner.ts`). It's the fallback when a free account has used its AI scans | Medium. The fallback fails offline or when that CDN is blocked, and jsDelivr isn't in the privacy policy's list of services. It only receives the phone's IP address, never the photo | **Fixed in code (issue #324):** the worker, cores and English data now ship with the app (+10.9 MB) and `createWorker` uses the local files. Waiting on a device check (`docs/OWNER_TODO.md`) |
| 10 | **No app-level privacy manifest** (`ios/App/App/PrivacyInfo.xcprivacy`) | Medium. Apple emails a warning (ITMS-91053) after upload if the app's own code uses certain APIs, such as UserDefaults, without declaring a reason | Check the email App Store Connect sent after your last TestFlight upload. If it lists missing API declarations, I can write the file. It then has to be added to the App target in Xcode |
| 11 | Four lint warnings in `src/App.tsx` (missing `cloudUser` in effect dependencies) | Low | Fine for launch. Clean up with the planned App.tsx split |
| 12 | Design review leftovers: App.tsx is 2,480 lines; "Pick 3 wines you've loved" onboarding; one icon set | Low for launch | First sprint after launch (see Growth #1) |

Checked and fine: iPhone-only build (`TARGETED_DEVICE_FAMILY = 1`), version 1.0, export compliance pre-answered (`ITSAppUsesNonExemptEncryption = false`), camera, photo and location usage strings, an App Tracking Transparency prompt for free accounts, and a 21+ check before Find a bottle. Report, block and delete-account flows are wired as the checklist describes. A build without the RevenueCat key says purchases are unavailable.

---

## (b) Only you can do these

Ranked by launch risk. Each is a checklist to run on the build you will submit.

### 1. Make a Sandbox purchase work end to end (blocks review)
- [ ] App Store Connect → **Business**: Paid Apps agreement shows *Active*, with tax and banking filled in
- [ ] Subscription group with `decanti_pro_annual` and `decanti_pro_monthly`, both *Ready to Submit*, each with a display name and description
- [ ] 14-day free trial set as an introductory offer on `decanti_pro_annual`
- [ ] RevenueCat: both products attached to the `pro` entitlement, in the **current** offering
- [ ] RevenueCat webhook points at the `revenuecat-webhook` function, and its secret is set in Supabase Edge Function secrets (`mobile/REVENUECAT_SETUP.md` 2F and 3A)
- [ ] Codemagic `decanti_env`: `VITE_REVENUECAT_IOS_API_KEY` is set (`appl_…`)
- [ ] On a TestFlight build signed in with a Sandbox tester: buy Yearly, see the trial in the Apple sheet, force-quit, and confirm Pro is still on. In Supabase, `profiles.is_pro` is `true`. Restore works on a second install. Cancel the Sandbox subscription afterwards The trial part is an accepted risk, not a blocker (Matt, 2026-12-26, #393)

### 2. App Store Connect listing (blocks submission)
- [ ] Privacy policy URL: `https://decantiwine.com/privacy.html`. Support URL and **developer website**: `https://decantiwine.com`. The website is what AdMob checks for `app-ads.txt`
- [ ] **App Privacy** answers:
  - Contact Info (*Email Address*, *Name*): App Functionality, linked to the user, not tracking
  - Contacts (*Contacts*: who your friends in the app are, which Apple calls a social graph; the phone's address book is never read): App Functionality, linked to the user, not tracking
  - User Content (*Photos or Videos*): App Functionality, linked to the user, not tracking. Wine and profile photos are kept with the account
  - User Content (*Other User Content*: notes, ratings, place names): App Functionality, linked to the user, not tracking
  - Purchases (*Purchase History*): App Functionality, linked to the user, not tracking
  - Identifiers (*User ID*, the account ID): App Functionality and Analytics, linked to the user, not tracking
  - Identifiers (*Device ID*): Third-Party Advertising, App Functionality (the push token and the install ID) and Analytics (the random ID PostHog keeps for each install), linked to the user, **used for tracking** (the ads part)
  - Usage Data (*Advertising Data*): Third-Party Advertising and Analytics (which ad or link led to an install, #538), linked to the user, **used for tracking**
  - Usage Data (*Product Interaction*) and Diagnostics (*Crash Data*), both PostHog: Analytics, linked to the user, not tracking
  - **Location**: "Use current location" sends the phone's position to Photon (OpenStreetMap) to find the place name. Declare *Precise Location*: App Functionality, not linked to the user, not tracking. The position is sent unrounded, which Apple counts as precise at three or more decimals
  - Tracking: **Yes** (AdMob, after the ATT prompt)
- [ ] Age rating questionnaire answered with frequent alcohol references (expect 17+)
- [ ] 6.7-inch iPhone screenshots only. Lead with the menu scan results, then the ranked cellar, then the friend feed
- [ ] Review notes: a demo account email and password with a few wines in it. Say Pro is an auto-renewable subscription testable in Sandbox (`decanti_pro_annual`, `decanti_pro_monthly`), and say where to find it: More → Decanti Pro
- [ ] Attach both subscriptions to the version you submit. A first subscription must be submitted with an app version

### 3. Codemagic `decanti_env` for the release build
- [ ] `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- [ ] `VITE_REVENUECAT_IOS_API_KEY`; product IDs can stay at their defaults
- [ ] `VITE_POSTHOG_KEY`, missing from the list in `codemagic.yaml`'s comment. Without it you launch blind
- [ ] The same key as a Supabase function secret `POSTHOG_KEY` (Edge Functions → Secrets), then redeploy `revenuecat-webhook`, `dispatch-notification-push` and `send-trial-reminders`. This turns on the trial events and tags pushes by kind
- [ ] `VITE_ADMOB_TEST_MODE=false`, only after AdMob shows the app as verified
- [ ] `VITE_ADMOB_DEBUG_PROBE`, `VITE_ADMOB_SHOW_FOR_PRO` and `VITE_ADMOB_PRODUCTION_TEST_FALLBACK` **not set**
- [ ] In the build log: `[configure-admob-ios] GADApplicationIdentifier → ca-app-pub-5228268438882570~1709768455`

### 4. Supabase sign-in email (blocks real users)
- [ ] Custom SMTP set up (Resend, Postmark or similar). The built-in sender only mails your own team, so new sign-ups never get their confirmation email
- [ ] Authentication → Rate Limits: emails per hour raised above 30
- [ ] Redirect URLs include `com.northline.decanti://login-callback`, `https://decantiwine.com/reset-password.html` and `https://decantiwine.com/login-callback.html`
- [ ] Reset Password email template shows `{{ .Token }}` and the `token_hash` link from `mobile/STORE_RELEASE.md` §3
- [ ] Authentication → Sign In / Providers → **Apple** → Client IDs: `com.northline.decanti.auth,com.northline.decanti` (keep the Services ID, add the bundle ID). Native Sign in with Apple on iOS needs the bundle ID; until it's added the app falls back to Apple's web page (`mobile/APPLE_SIGN_IN.md` §2)
- [ ] Sign up with a brand-new email address on the release build. The confirmation arrives, and the link opens the app

### 5. AdMob
- [ ] App added in AdMob and linked to the App Store listing once it is live
- [ ] Privacy & messaging: GDPR message **published**
- [ ] Apps → app-ads.txt shows *Verified* (after this PR is deployed to decantiwine.com)

### 6. PostHog
- [ ] Project created, "Discard client IP data" on, Error tracking opened once
- [ ] Your own account and each TestFlight tester marked `$internal_or_test_user = true`

### 7. Device pass on the submitted build
Walk the manual smoke list in `mobile/RELEASE_CHECKLIST.md`, plus what this PR changed:
- [ ] More → Decanti Pro (free account) opens the Pro sheet directly
- [ ] More → Manage subscription (free): plan card with the wines meter, See plans, Restore purchases, Promo code. On Pro: "Billed through App Store" and Manage in App Store
- [ ] Social feed cards: reactions, Save, Add to cellar, share and the ••• menu all work
- [ ] A menu scan on a free account says "N free AI scans left"
- [ ] Continue with Apple opens Apple's sheet over the app (Face ID), not a web page. Cancelling returns to the sign-in screen. A first-time Apple sign-in shows your name in the profile. Saving a guest account with Apple keeps its wines

### 8. Launch day
- [ ] On launch day, switch on the store links and redeploy (item 8 above; `docs/OWNER_TODO.md`, Launch day)
- [ ] Redeploy the website (no Edge Function: shared links lead to site pages)

---

## (c) Look and feel

Ranked by how much it affects first impressions.

### Fixed in this PR
| # | Screen | Before | After |
|---|---|---|---|
| 1 | **Manage subscription** | A plan box inside a card, a plain bullet list, red underlined legal links, its own price buttons, and the page often opened mid-scroll | A plan card with a usage meter (wines 6 of 8, free AI scans 5 of 5), the same ✓ benefit list as the Pro sheet, one See plans button, and a quiet row of Restore · Promo code · Privacy · Terms. Pro: plan card plus Manage in App Store |
| 2 | **Social feed** | About 195px per card: name, winery, time, reactions and actions on five rows, so two cards per screen | About 150px. The score sits in its own column like the cellar, winery and time share a line, and reactions and actions share the bottom row. Three cards per screen. Badge cards use the same row instead of loose "View cellar · Report" text |
| 3 | **Menu scan results** | Four stacked buttons of different widths per wine | Add to cellar and Save side by side at one width; Share and Find a bottle as links. About 70px shorter per wine |
| 4 | Banner ad placeholder | A red dashed box while the ad loads | A plain strip in the page colours |
| 5 | Taste quiz, first question | "Skip" in the corner and "Skip" on the main button | The corner reads "Not now", matching the opening card |
| 6 | White theme | Card and settings highlights stayed red | They follow the theme accent (terracotta) |

### Still open
| # | Issue | Suggestion |
|---|---|---|
| 7 | Menu result cards are still tall: three taste sliders per wine | Show one line ("Medium body · Dry · Crisp") and the sliders on tap |
| 8 | Scores with quarter steps read fussy in lists ("8.75/10", "7.25/10") | Product call: keep quarter-step rating input but show one decimal in lists and the feed (8.8). Your call; not changed |
| 9 | The expanded cellar card is very tall (taste, tags, sliders before notes) | Collapsed rows: rank, name, vintage, type dot, score (from the design review) |
| 10 | A failed menu scan is plain grey text with no next step | Show it as a card with **Try another photo** |
| 11 | Uppercase small labels at several levels (TASTE QUIZ · 60 SECONDS, YOUR TASTE, EXAMPLE, settings headings) | Keep caps for settings section headings only |
| 12 | Android only: the Stats lock floats above the tab icon. iOS uses the native tab bar, so it isn't affected | A small lock on the icon's corner. **Fixed in code (issue #326):** the lock is a badge on the chart icon's corner; a look in the next Android emulator batch is queued in `docs/team/NATIVE_CHECKS.md` |

### General design: colours, buttons, spacing
- **Colour.** The burgundy and gold palette is strong and consistent, and the White theme holds up. Score colours (red → green) read well on both. The weak spots were hard-coded reds, now fixed. The stylesheet still has 177 raw hex values; most are inside the two theme blocks, which is correct.
- **Buttons.** Three kinds, used consistently: filled red pill (primary), outlined pill (secondary) and underlined text (tertiary). The problems were layout, not style. Secondary pills were stacked as full rows (menu results) and links were coloured accent red (old subscription page); both are fixed. Rule of thumb: at most one filled button per card; two secondary actions side by side; anything else as a link.
- **Spacing and shape.** There are about 20 different corner radii (999px, 14, 12, 10, 18, 9, 8, 16, 22, 5…) and card padding varies from 0.75 to 1.2rem. Nothing looks broken, but cards on different screens feel slightly different. A post-launch cleanup could set three radius tokens (pill, 12px card, 8px chip) and two padding steps (0.85rem compact, 1.1rem roomy). That's a safe, mechanical change.

---

## Growth: five changes for the first 90 days

Plans only; nothing here is built. For each, I checked whether the events in `docs/ANALYTICS.md` can measure it.

| # | Change | Why | Can PostHog measure it today? |
|---|---|---|---|
| 1 | **Onboarding to three wines.** After the taste quiz, "Pick 3 wines you've loved" from a list of about 200 common bottles. Then a three-tap quick log (name → rating → save) with the rank reveal | Wine #3 is when ranking, menu scans and the review prompt start paying off. Today a new account starts empty | **Mostly.** `signed_up` → `wine_added` (`tried_count` 1 and 3) and the `taste_quiz_*` events cover the funnel. **Gap:** `wine_added` doesn't say how the wine was added. Add `method` (`label_scan`, `manual`, `seed_pick`, `import`, `menu`) |
| 2 | **Share and invite loop.** After a new #1 or a 9+ rating, offer the share card ("Your new #1"). In the feed, "Add to cellar" on wines you drank together. Push invite codes (friend gets extra scans, you get 30 days of Pro) | Friends are the cheapest acquisition channel, and the feed is what keeps people opening the app | **Half.** `wine_shared` and `invite_shared` count the sends. **Gap:** nothing records the other side. Add `referred: true` on `signed_up` when an invite code was used, plus `friend_added`. Count share-page visits in the `wine-share` function |
| 3 | **Pro trial conversion.** Show the paywall at moments of value, not only at limits: after a free menu scan ("see how much you'd like each"), at wine 6 of 8, and on the Stats teaser. Keep the trial-reminder push | The 14-day trial only earns money if people reach a reason to keep Pro before day 14 | **Up to checkout.** `paywall_viewed` → `checkout_started` → `purchase_completed` by `source` works. **Gap:** trial-to-paid and cancellations happen in the App Store, out of the app's sight. Send `trial_converted` and `trial_cancelled` to PostHog from `revenuecat-webhook`, or read them in RevenueCat's charts |
| 4 | **App Store listing (ASO).** Name and subtitle with search words ("Decanti: Wine Tracker & Menu Scanner"). Screenshots led by the menu scan. Ask for a rating after wine #3 and a good scan, not on launch | Most installs will come from App Store search. Ratings decide whether you show up | **No, and it doesn't need to.** Impressions, page views and downloads by keyword live in **App Store Connect → Analytics**. **Gap:** add `review_prompt_shown` so you can see how often the prompt fires, next to the rating count in App Store Connect |
| 5 | **Retention pushes.** Friend activity and reactions, monthly challenge progress, a Friday-evening "Out to dinner? Scan the wine list" (opt-in), and Your Year in Wine in December and January | Habit apps live or die in weeks 1–4; one useful nudge a week is the target | **Partly.** Weekly retention on `app_opened` works. **Gap:** there's no `push_opened` event, so you can't tell which pushes bring people back. Add it with `kind` (`friend`, `reaction`, `challenge`, `trial`, `dinner`) |

**Update:** the measurement gaps above are now closed: `wine_added.method`, `signed_up.referred`, `friend_request_sent`, `friend_added`, `push_opened` by `kind`, `review_prompt_shown`, `signed_in`, and server-side `trial_started` / `trial_cancelled` / `trial_converted`. Still open: counting share-page visits in the `wine-share` function (`seed_pick` arrives with growth item #1). See `docs/ANALYTICS.md`.

**Suggested order:** week 1, events for #1, #2 and #5 (small changes, so data is there from day one). Weeks 2–4: #1 onboarding. Month 2: #2 share prompts and #3 paywall moments. Month 3: ASO iteration from the first two months of App Store Connect data.
