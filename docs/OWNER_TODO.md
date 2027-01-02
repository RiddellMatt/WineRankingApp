<!-- Built from docs/owner-todo/ by scripts/build-lists.mjs. Don't edit this file: change the files in that folder. -->

# Your to-do list

Things Claude can't do for you: dashboard settings, deploys, store and account steps, and checks on a real device. Claude adds to this list in every session and ticks items off once it can confirm they're done. To finish one yourself, tell Claude in chat.

Newest first under To do. Each item says where it came from and why it matters. "Start here" ranks the open ones.

## Start here

Ranked 2026-12-24 against the release target (iPhone live by 2027-01-31). Tap a link for the full steps.

### Pull requests waiting for your decision

- [ ] [#1067](https://github.com/RiddellMatt/WineRankingApp/pull/1067): Reports: a private place to hold reported files as evidence (#828)
- [ ] [#1137](https://github.com/RiddellMatt/WineRankingApp/pull/1137): Photo clean-up: keep photos while a report concerns the account (#1082)
- [ ] [#1140](https://github.com/RiddellMatt/WineRankingApp/pull/1140): A guest's code is checked against their own request first (#1136)
- [ ] [#1141](https://github.com/RiddellMatt/WineRankingApp/pull/1141): Share a wine list to Decanti from Mail, drive apps and Files (iPhone)
- [ ] [#1142](https://github.com/RiddellMatt/WineRankingApp/pull/1142): Reports are kept for 90 days after an account is deleted (#1138)
- [ ] [#1158](https://github.com/RiddellMatt/WineRankingApp/pull/1158): Simulator flows for a shared file and a first wine, and what their run settled (#648, #940)
- [ ] [#1162](https://github.com/RiddellMatt/WineRankingApp/pull/1162): Know which country a wine comes from: US states, Lebanon and many more regions (#1050)
- [ ] [#1163](https://github.com/RiddellMatt/WineRankingApp/pull/1163): A failed scan says when it was our side, and never offers a Try again that is a basic scan (#1011, #1008)

### Do now, on your phone

**Reply to Claude in chat**

1. [Say whether a Google Play listing exists](#store-screenshots-514). The store pictures are checked; uploading them waits for the release build.
2. Before launch: [go through the points kept off GitHub](#points-kept-off-github-to-go-through-with-claude), in a new chat.

**In your phone's browser or mail**

3. Watch for Apple's [Small Business Program confirmation](#app-store-listing-421): 15% instead of 30% of every sale. You applied on 2026-12-29.
4. Watch for Apple's [privacy manifest email](#privacy-manifest): build 131 was uploaded on 2026-12-29.
5. Pay the City's invoice for the [business license](#company-and-store-accounts) (under 3a) when it arrives. You applied on 2026-12-30; they say 2 to 3 business days.

**In the app, on the current TestFlight build** (132, 2027-01-01; from `cfd4a460`)

6. [The new screens on build 132](#the-new-screens-on-your-iphone-build-132): Cellar, wine details, Add, a menu scan, Social, Passport and Stats. About 10 minutes.
7. What the airplane mode checks left: the label part of [basic scan offline](#basic-scan-offline).
8. Next time you're out: [scan real menus or shelves](#same-wine-matching-404), and save one wine for the ["How was it?" reminder](#how-was-it-reminder).
9. A few minutes each, any time: [White theme leftovers](#iphone-on-any-testflight-build-from-292-on), [release fixes](#iphone-and-android-on-the-testflight-build-from-301-started-2026-12-12), and the [Friday dinner reminder](#iphone-on-a-build-from-after-pr-302).

### Better at a computer

1. Before launch: [set up the private place for reported files](#private-place-for-reported-files-828). Start by saving its secret in Supabase, then tell Claude in a new chat.
2. The D-U-N-S number arrived on 2026-12-31: [ask Apple to convert the account, then open the Google Play account](#company-and-store-accounts) (steps 9 and 10). Blocks release.
3. Before launch, free: [register Decanti with NCMEC's CyberTipline](#email-alert-for-user-reports-617) (step 7).
4. After the Apple conversion and the Google Play account: accept the [Apple and Google badge terms](#website-badges-and-icon-515). The terms bind whoever holds the account, so not before.
5. Before the store submission, once Claude has closed #1082: [turn on the deletion of guest accounts left behind](#delete-guest-accounts-left-behind-1030). One setting in Supabase.
6. [Security checklist](#security-documents-594): read it and sign before the release build. The settings are filled in.

### Waiting for the next TestFlight build

### Can wait

- [Renew the Apple sign-in secret by 2027-05-26](#apple-sign-in-secret-for-android-and-web-637), or Continue with Apple stops on Android and the web in late June.
- [Make the repo private](#make-the-repo-private), just before Decanti's release: about $80 to $145 a month on GitHub at the pace of late December, less when work slows.
- Optional or tidying: [Supabase deploy token](#deploys), [Codemagic cap](#codemagic), [lower the App Store key](#app-store-connect-access-for-claude), [agent testers trial](#agent-testers-trial).
- In launch week: [move Resend to a paid plan](#email-sign-up-before-confirm-email-goes-on-931), so sign-up emails do not stop at 100 a day.
- Once Google approves the AdMob account: [ads before launch](#ads-before-launch-558), then the [tracking prompt with real ads](#consent-and-tracking-prompts-with-real-ads-495).
- After release, before any paid ad: [start the installs report, make the first campaign link, and turn on Apple Ads in RevenueCat](#where-installs-come-from-538).
- After release, or with Android: [store links on launch day](#launch-day), [Android icon switch](#android-icon-switch), [home-screen widget](#apple-developer-xcode-and-codemagic), [bottles at home](#collectors-bottles-at-home).

## To do

### The new screens on your iPhone (build 132)

- [ ] **Look at the redesigned screens in TestFlight build 132** (2027-01-01, #1013 to #1018, from the night shift of 2026-12-31). About 10 minutes.
  1. Cellar: scroll fast, then slowly. The search bar and the score headings stay put, with no wine showing through.
  2. Wine details: open a wine from deep in the list and scroll up and down quickly. The sheet never ends too high, with its title under the clock (#1044).
  3. Add: tap the red button under Label, Menu and Shelf. The camera opens straight away, with no menu first.
  4. Menu scan: the waiting screen is solid, with no tab bar or ad showing. Then tap a few wines: each opens in place and the list doesn't jump.
  5. Social: tap "…" on the last post above the tab bar. The whole menu shows.
  6. Passport: the stamps show flags, and a swipe from the left edge goes back to Profile.
  7. Stats: skip it in this build. It is being replaced, and [its own item](#the-new-stats-screen-on-your-iphone-994) says what to look at in the next one.

  Tell Claude what looks wrong; a screenshot helps. Why: they were checked in a browser at both iPhone sizes, never on a real phone.

### Points kept off GitHub, to go through with Claude

- [ ] **Go through the points kept off GitHub** (2027-01-01, from the day shift of 2026-12-31, 7:10pm ET). They are in [that shift's chat](https://claude.ai/code/session_018BtSFURnFLuZZAvuaUQR6X), in the long reply that lists what waits on you, under "Private, not on GitHub". Open a new chat, paste that section, and ask Claude to help you decide on the first one and fix the rest. Why: the first needs your decision before launch, and this repo is public, so the details aren't written here.

### Private place for reported files (#828)

Added 2027-01-01 by the day shift of 2026-12-31, 7:10pm ET (issue #828, pull request #1067). Required before launch: the law asks that what we report to NCMEC is kept for a year where only people who need it can open it. The database change is live and checked since 2027-01-01 and nothing uses it yet. The order matters: the secret before the merge, because the merge publishes the privacy sentence.

- [ ] **1. Save the function's secret** (2026-12-31, #828). Let your password manager make a password of 40 letters and digits, and keep it there as "Decanti hold-evidence". Then Supabase > Edge Functions > Secrets > add `HOLD_EVIDENCE_SECRET` with that value. Never paste it in chat. Why: without it, or with one under 32 characters, the function refuses every call.
- [ ] **2. Read the new privacy sentence** (2026-12-31, #828), at https://decantiwine.com/privacy.html under "How long we keep it": "If we report content to NCMEC, we keep a copy of it and related account details for 1 year in a restricted store, even if the account or content is deleted." It goes live when the pull request merges (until then it is in the pull request), so say so before the merge if you want other words. Why: it is a public promise.
- [ ] **3. Merge, then deploy** (2026-12-31, #828). Reply "the evidence secret is saved, merge and deploy #1067" in a new chat. Claude brings the pull request up to date with `main`, merges it, deploys `hold-evidence` straight after in the same chat, and reports the version. Why: from the merge on, the privacy policy promises a store that only works once the function is live.
- [ ] **4. Test it with harmless files** (2026-12-31, #828), on the test account only, about 10 minutes.
  1. In Supabase > SQL Editor, run this and copy the ID it prints. You also get the usual report email.

     ```sql
     insert into public.user_reports (reporter_id, target_user_id, reason, note)
     select r.id, t.id, 'other', 'evidence test, harmless' from auth.users r, auth.users t
     where r.email = 'testdecanti+free@gmail.com' and t.email = 'testdecanti@gmail.com'
     returning id, target_user_id;
     ```

  2. Storage > `wine-photos` > the folder named with the `target_user_id` it printed (create it if it isn't there): upload any harmless picture as `evidence-test.jpg`.
  3. Edge Functions > `hold-evidence` > Test: method POST, header `x-evidence-secret` with the secret, body `{"report_id": "THE ID", "remove": ["wine-photos/THE TARGET_USER_ID/evidence-test.jpg"]}`. If that page has no place for a header, stop and tell Claude.
  4. Expect `"ok": true` and `"removed": 1`. Send Claude the answer: it holds counts only. `"ok": false` with only `missing` above zero, and `"run_again": false`, is fine here too: it means a wine on the test account names a photo that no longer exists. Look yourself that `evidence-test.jpg` is gone from `wine-photos` and that `evidence` has a folder named with the report ID.
  5. Run the same once more: the same answer again.
  6. Clean up: delete that folder in Storage > `evidence`, and the row in Table Editor > `user_reports`.

  Why: it has run against a local copy of Supabase, never against the real one.
- [ ] **5. Check two-factor sign-in on your Supabase login** (2026-12-31, #828). Supabase > your picture > Account preferences > Security: an authenticator app should be listed. If not, add one. Check too that nobody else is a member of the organization. Why: whoever can open the dashboard can open the evidence.

### Delete guest accounts left behind (#1030)

Added 2026-12-31 by the night shift (issue #1030). You decided on 2026-12-30 that Decanti deletes a guest account 30 days after its wines moved to another account, before the store submission. It starts as a dry run that only counts, so nothing is deleted until the step below. The migration, both functions and the new privacy words went in on 2027-01-01.

- [ ] **Turn off the dry run** (2026-12-31, #1030), before the store submission, once [#1082](https://github.com/RiddellMatt/WineRankingApp/issues/1082) is closed (Claude works on it; the test and the "same values" migration are done). In the Supabase dashboard: Edge Functions > Secrets > add the name `DELETE_LEFTOVER_GUESTS` with the value `on`, in small letters and without spaces or quotes. It isn't a secret. Then tell Claude "leftover guests is on": it checks the next daily run, where the throwaway guest from the test of 2027-01-01 should be the one deleted. Until then, leave the wine "Leftover guest test" in the free test account as it is: without it, the guest is kept. To stop it again, delete that entry. Why: until then the pages promise a deletion that doesn't happen. A deleted guest can't be brought back.

### Email sign-up, before Confirm email goes on (#931)

- [x] **Resend: turn off tracking and check the plan** (2026-12-30, #931, night shift). About 3 minutes. Resend → Domains → your domain: turn off click tracking and open tracking. Then check which plan you're on: the free one allows 100 emails a day, which is enough for testing but may not be for launch day. Why: tracking can break the links and codes in sign-in emails, and past the limit people can't sign up by email or reset a password. **Done 2026-12-30:** click and open tracking are both off (Matt). The plan is the free one: 3,000 emails a month and 100 a day, with no card on file.
- [ ] **Resend: move to a paid plan in launch week** (2026-12-30, #931). Resend → Settings → Billing → Upgrade, next to Transactional, a few days before the release goes live. Check the price there first. Why: the free plan stops at 100 emails a day, so with Confirm email on, about 100 email sign-ups and password resets in one day would lock out the next person.
- [ ] **Supabase: replace two email templates** (2026-12-30, #931). About 5 minutes; safe while the setting is off. Supabase → Authentication → Emails: open **Confirm sign up**, set the subject to `Your Decanti code` and paste the text for it from `mobile/STORE_RELEASE.md` ("Confirming an email address"). Do the same for **Change email address**. Then under Sign In / Providers → Email, check that **Email OTP length** is 6 and note the expiry. Why: the app asks for a code, and today's emails have a link instead.
- [ ] **Supabase: turn on Confirm email, with Claude in the chat** (2026-12-30, #931). About 20 minutes, only once the templates above are in (the migration was applied on 2027-01-01), testers have updated to a build that has the code screen and the #1049 and #1081 changes, and one real password-reset code has arrived. At least a week before the App Store submission. First, Claude runs the migration's check again and goes on only if it shows `triggers` 1 and `enabled` true. Then, in Supabase, find **Require current password when changing** and **Secure password change** (likely on the same page as Confirm email, below). Both should be off: with the first on, a password can't be saved after the code; with the second on, a save more than 24 hours after signing in is refused. If either is on, stop and ask Claude before changing it. Then: Supabase → Authentication → Sign In / Providers → Email → **Confirm email** on. In the same sitting, with addresses you own: (a) sign up, enter the code, sign out, sign in; (b) as a guest with wines, save by email, check the wines are there, sign out, sign in with the password; (c) type a wrong address, then the right one; (d) sign up without entering the code, then Continue with Google with that address; (e) sign up, close the app fully, open it, enter the code: it asks for a new password, and only that one signs in; (f) do (e) again with another address, but sign out instead of choosing a password, then use "Forgot password?" and check that it gets you in. If anything fails, turn it off again. After that, anyone who signed up while it was on and never entered their code can sign up again and get in, but must use "Forgot password?" the next time. That needs email to be working, so if you turned it off because emails weren't arriving, tell Claude. Why: an account should belong to an address its owner can open. On older builds a new email sign-up gets stuck.

### The new Stats screen on your iPhone (#994)

- [ ] **Look at Stats in the next TestFlight build after #1116 merges** (2027-01-01, #1116; build 132 still has the old screen with the dots). About 3 minutes.
  1. Open Stats with your own cellar and go through the five tabs: Price, Type, Country, Grape, Scores. Each should say one thing you understand without a key.
  2. Check that each headline matches the figures under it.
  3. Tap a price range, a country and a score column: each opens its wines. Tap Best value and Biggest splurge: each opens its top 3.
  4. In the iPhone's settings, set the text size larger and open Stats again. The tab row should scroll sideways, and it should be obvious that there are more tabs.
  Why: it was checked in a browser at both iPhone sizes, never on a real phone.

### Ads before launch (#558)

- [ ] **Decide on the US states message, and check the ad partners** (2026-12-29, issue #558, to-do session). About 5 minutes in AdMob, once the account is approved and before launch.
  1. Privacy & messaging, **US states**: no message exists. The launch is in the United States only, and some states give people a right to refuse ad tracking. Ask Claude for the recommendation and the steps first; don't publish one before that.
  2. Privacy & messaging, **European regulations**: the message says "shared with 0 partners". Send Claude a screenshot of the ad partners setting. It only matters before Decanti is sold in Europe.
  3. Privacy & messaging, for iOS (Google may call it the **IDFA explainer**): is a message published for Decanti that shows before Apple's tracking question, and what does it say? Send Claude a screenshot (added 2027-01-02, night shift). The one seen in the simulator belongs to Google's sample app, not our account. Apple can reject an explainer that pushes people to tap Allow.
  Why: these decide which ads may be shown, and what people are asked first.

### Delete a throwaway branch (#648)

- [ ] **Delete the branch `claude/648-negative-throwaway` on GitHub** (2026-12-28, day shift, #648). On the repository's Branches page, find it and press the bin. It holds one commit that breaks the app on purpose (the save wait set to 14 seconds) for the simulator run that had to fail; the run is done and a session can't delete branches from here. Can wait. Why: nobody should ever build or merge from it.
- [ ] **Delete the branch `claude/debug-name-load-556` as well** (2027-01-01, night shift of 2026-12-31, #556). Same page, same button. It only added logging to find out why a test failed. Can wait. Why: it is never to be merged.

### Email alert for user reports (#617)

Added 2026-12-28 by the night shift (issue #617). When someone reports a person or a wine, you get an email at info@decantiwine.com. The alert has worked since 2026-12-29; only step 7 is left. How to handle a report: `docs/REPORTS.md`.

- [x] **5. Reports of sexual content involving a child: what the law asks** (2026-12-28, #617, #828). **Decided 2026-12-30:** Matt uses the federal law as our answer instead of paying a lawyer now. It is written into `docs/REPORTS.md`; the private place for such files (#828) must be ready before launch.
- [x] **6. Watch for NCMEC's answer about registering** (2026-12-30, #617). Claude sent the question from admin@lowcountrylabs.app on 2026-12-30, with Matt's OK: should a small app register before launch, and does it cost anything? Tell Claude when they reply. Why: a registered company has its own way to report, and it is better set up before it is needed. **Answered 2026-12-31:** they recommend registering before launch, and it is free. Until then, the public form works.
- [ ] **7. Register Decanti with NCMEC's CyberTipline** (2026-12-31, #617). Before launch, about 10 minutes, free. Fill in the form at https://esp.ncmec.org/registration as Lowcountry Labs Software LLC, with the business address, phone and admin@lowcountrylabs.app. NCMEC reviews it before the account opens. Tell Claude when it's sent. Why: a registered company gets a secure form that takes files and gives a receipt, so it is ready if it's ever needed.

### Apple sign-in secret for Android and web (#637)

- [ ] **By 2027-05-26: renew the Apple sign-in secret** (2026-12-26, issue #637). About 10 minutes, at a computer. The current one was made on 2026-12-26 and stops working around 2027-06-24.
  1. Follow `mobile/APPLE_SIGN_IN.md`, section 2A: generate a new secret from the same `.p8` file in Chrome or Firefox, paste it into Supabase, and test it. Keep that `.p8` file somewhere safe until then.
  2. Tell Claude the new "Valid until" date.
  Why: when it expires, Continue with Apple stops working on Android and in the browser, with nothing to warn us. The iPhone app's own Apple sign-in isn't affected.

### Google Play Data safety form and install sources (#538)

- [ ] **When you fill in or next edit the Play Console's Data safety form, check it against the install-source change** (2026-12-25, the gate on PR #629). Only matters once #629 is merged and before the Play release.
  1. On Android the app reads the Play install referrer (which ad or link led to the install) and sends it to PostHog with the account identifier.
  2. In Play Console → App content → Data safety, see whether that needs an answer under "App activity" or "Device or other IDs", used for analytics. If you're unsure, ask Claude in chat for the planned answers; no report has checked this form yet.
  Why: Google compares the form with what the app sends, the same way Apple does with App Privacy.

### Where installs come from (#538)

- [ ] **Read the new privacy policy wording** (2026-12-25, issue #538, pull request #629). About 2 minutes. It went live when that pull request merged.
  1. Open decantiwine.com/privacy.html and read **How you found the app**. It says the app asks Apple or Google Play when it first opens, before anyone can turn usage data off, that PostHog, our analytics provider, receives the answer, and that turning usage data off stops this from the next launch.
  2. If you'd rather nothing is asked before the person can choose, tell Claude in chat, before the build with #538 goes to review. The app would then have to ask permission or wait, and some ad installs would go uncounted.
  Why: it is new public text about people's data, and it promises what the app does.
- [ ] **Say OK in chat to start Apple's installs report** (2026-12-25, issue #538). Once the app is on the App Store. It is one write to App Store Connect, so Claude shows you the exact request first.
  1. Reply "start the installs report". Claude sends it once; the first files come 1 to 2 days later.
  Why: installs from the website, QR codes and the Instagram bio show up only there, and Apple has nothing for the weekly brief until someone asks.
- [ ] **Turn on Apple Ads in RevenueCat** (2026-12-25, issue #538). About 5 minutes, at a computer, before the first paid ad.
  1. RevenueCat → your project → Integrations → **Apple AdServices** → Add Apple Search Ads integration.
  2. With an Apple Ads Advanced account, use the Advanced section: **Sign in with Apple**, read-only access. With Basic, step 1 is all.
  3. When you set up the ads, leave age and gender targeting off. Apple hides where those installs came from.
  Why: RevenueCat then shows revenue by campaign and keyword name. Without it, PostHog still shows the campaign, but only as a number.
- [ ] **Make the first campaign link** (2026-12-25, issue #538). About 3 minutes, at a computer, a day after the first App Store downloads.
  1. App Store Connect → Decanti → Analytics → Acquisition → Campaigns → **+**, and name it `instagram_bio`.
  2. Put the link in the Instagram bio, and send it to Claude: the number after `pt=` goes in every other link.
  Why: Apple counts installs only from links with that number. The names to use are in `docs/ANALYTICS.md`.

### A wine added offline by a member the server missed (#564 gap 1, PR #585)

Added 2026-12-24 by the day shift (10:10am ET; log on #457).

- [ ] **Say how a phone check should make the server miss a Sandbox purchase** (open since #525; also asked under the night shift's #564 item below). Until then the phone check for this change, queued in `docs/team/NATIVE_CHECKS.md`, can't be run, and it ships tested in Chromium only.

### Make the repo private

- [ ] **Make the repo private** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Do it with Claude just before Decanti's release, not sooner (Matt, 2026-12-26): it costs money each month, and matters more once real customers' data is in the app.
  - GitHub's test runs are free only while the repo is public. Private repos get machines half the size, so each run costs more. At the pace of the week of 2026-12-22, the regular checks come to roughly $80 to $145 a month; at a quarter of that pace, $10 to $30 (estimates, 2026-12-29; they replace the earlier $40).
  - The full harness on GitHub (PR #906) turns itself off when the repo goes private, and sessions run it themselves again. To keep it on, set the repository variable `HARNESS_ON_GITHUB` to `on`: about $90 a month more at that pace, about $20 at a quarter of it.
  - It needs a card on GitHub, and a $50 monthly budget there as a cap. Without a card, or once the budget is used up, the runs stop, and so do website updates.
  - Codemagic and Claude's GitHub app need to keep their access.
  Why: anyone can read the database layout and server functions while it's public.

### Night shift, 2026-12-24 (log on #457)

Added 2026-12-24 by the night shift. Updated 2026-12-24 by the next night shift: #576 and the #564 pull requests have merged since.

- [ ] **#564: say how to test it on a phone.** The wording is settled (your choice A, merged in #601), and all three gaps are merged. Still yours: how should the phone check make the server miss a Sandbox purchase, or is that accepted as untested? Three phone checks wait on it.
- [ ] **Delete the branch `claude/throwaway-launch-crash-495`** or tell Claude to. It crashes the app on purpose for the simulator check and must never be merged; it has no pull request.

### Security documents (#594)

Added 2026-12-24 by the night shift. The five pages are in `docs/security/`; start with its `README.md`.

- [ ] **Read and sign the launch checklist** (2026-12-24, issue #594 pull request). About 20 minutes, before the release build.
  1. Open https://github.com/RiddellMatt/WineRankingApp/blob/main/docs/security/5-launch-checklist.md and read it, then any of the other four pages you want.
  2. Tell Claude in chat "signed", with the open items you accept for launch. Claude fills in the sign-off line with your name and the date.
  Why: it records what you knew was open when Decanti went public.

### Wake a shift when you comment on GitHub (2026-12-24)

- [ ] **Do the one-time setup** (2026-12-24, from your "draft fixes 3 and 4" in the launcher's chat; [#599](https://github.com/RiddellMatt/WineRankingApp/pull/599) merged 2026-12-25, so step 1 is done). About 10 minutes at a computer. Nothing fires until both secrets exist.
  1. Done: #599 is merged, so the workflow is on the default branch.
  2. Open https://claude.ai/code/routines and edit the scheduled task **Decanti day shift (Haiku launcher, merges per #52)**. If the task has been renamed or replaced again, use whichever enabled Decanti day-shift task is in the list.
  3. Under Trigger, press **+**, choose **API**, then **Generate token**. Copy the token (it is shown once) and the fire URL shown beside it (`https://api.anthropic.com/v1/claude_code/routines/trig_.../fire`).
  4. In GitHub, open WineRankingApp, Settings, Secrets and variables, Actions, and add two repository secrets: `SHIFT_FIRE_URL` (the URL) and `SHIFT_FIRE_TOKEN` (the token). Never paste the token into a chat or an issue.
  5. Test once: type a short comment on any issue, wait about four minutes, and check that the launcher woke and a shift answered the comment. Tell Claude what happened.
  Why: on 2026-12-24 your four answers on GitHub waited about two hours for a session. With this, the wait is about four minutes.
  Not proven until step 5: whether firing this task by API wakes the launcher chat the way its schedule does, or starts a separate session. If it starts a separate one, the task's prompt needs a line for that; say so and a session will draft it.
  To switch it off: delete the two secrets, or open WineRankingApp's Actions tab, pick **Wake a shift when Matt comments** and choose **Disable workflow**.

### Basic menu scan (#497)

- [ ] **Try the basic menu scan on 3 printed wine lists** (2026-12-23, issue #497, PR #518). On a build that includes that pull request:
  1. Find three printed lists: one with no years, one with two columns, and one with glass and bottle prices.
  2. Either sign in as the free test account (its free AI scans are used up; Claude sets a password when you ask), or turn on airplane mode, scan, and tap "Use basic scan" on the message that appears.
  3. Photograph each list. For each, note how many wines are printed in the photo, how many the app read correctly (name, year and prices), and how many entries are wrong. Send Claude the photos and the three counts.
  Why: the new reader was tested on text from real lists, not on photos, so no store copy can claim anything about the basic scan until this is done.
  **Wait for #1038 (2026-12-30):** a first try on a page photographed from a screen listed 8 of 24 wines with garbled names. The three lists are worth photographing once a hard-to-read photo is handled.

### Consent and tracking prompts with real ads (#495)

- [ ] **Check the consent and tracking prompts once Google approves the AdMob account** (2026-12-23, issue #495, item 1).
  1. ~~Read `VITE_ADMOB_TEST_MODE` in Codemagic.~~ Done 2026-12-24: you read `false`, so builds use real ads.
  2. `false` means real ads. Missing, or anything else, means Google's test ads, which skip both the consent form and Apple's tracking prompt. (From #558 on, test-ad builds ask both too.)
  3. **On hold, 2026-12-29:** AdMob says the account is still being verified, and both apps say "Requires review". Until it is approved, a missing ad or consent form proves nothing. Tell Claude when AdMob or an email says it is approved.
  4. On a build with real ads, delete Decanti, install it again and open it on a free account: the tracking prompt should appear once, then the banner. Don't tap the ads, because they are live.
  Why: this is the only way to see that people are still asked, and that ads still load, after the change to how ads stop.

### Deploys

- [ ] **Optional: create a Supabase access token so deploys upload files instead of being retyped** (2026-12-23, the `scan-menu` deploy for #537; claude-roles #64). Nothing is blocked without it.
  1. Open https://supabase.com/dashboard/account/tokens and generate a token named `claude-deploy`. Copy it.
  2. Tell Claude in chat "the deploy token is ready". Claude opens a secure form for `api.supabase.com`; paste the token there, never in chat.
  3. Claude then writes a deploy script and uses it for the next deploy. Deploys no longer need your OK each time (2026-12-24).
  Why: the Supabase connector takes each file as typed text, so Claude retyped about 63 KB by hand for `scan-menu` and nothing compares the deployed code with the repo. The token can deploy and delete functions on your account, so treat it like a password; you can revoke it on the same page.

### Store screenshots (#514)

- [ ] **Upload the store pictures once the release build is chosen** (2026-12-23, issue #514).
  Done 2026-12-29: Matt compared the pictures with the iPhone. Only the reaction emoji differ slightly, which is expected and stays. The menu scan picture was retaken as a Pro account, with a line saying what needs Pro.
  1. Tell Claude whether Google Play Console has a Decanti listing yet.
  2. After the rebuild on the release commit, drag them into App Store Connect (Decanti → version 1.0 → Previews and Screenshots), both iPhone sizes, in this order: cellar, menu scan, wine, passport, friends. You left the order and upload method to the Growth agent on 2026-12-24.
  Why: version 1.0 can't be submitted without a screenshot set, and the pictures come from a browser, and only a phone shows Apple's own fonts for flags and emoji.

### Website badges and icon (#515)

- [ ] **Before launch: accept Apple's App Store badge terms** (2026-12-23, issue #515). Wait for the Apple conversion to the company (step 9 of the accounts item): the agreement is with whoever holds the developer account.
  1. Read the guidelines and licence at https://developer.apple.com/app-store/marketing/guidelines/, signed in with the company's developer account.
  2. Tell Claude in chat "I accept Apple's App Store badge terms for the company", with the date. Claude then adds the step that downloads the official black badge when the site is built, checks it against a fixed hash, and shows you the result.
  Why: without the badge the build stops once the App Store switch is on, so the launch update of the site would not go out. The file is Apple's, so it is never saved in this public repo.
- [ ] **Before launch: accept Google Play's badge terms** (2026-12-23, issue #515).
  1. Read the guidelines at https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/ and accept the terms shown when you download the badge.
  2. Tell Claude in chat "I accept Google Play's badge terms for the company", with the date, and whether the download needed a sign-in or a form. If it did, Claude stops and asks you how to supply the file.
  Why: the same as Apple's, for the Google Play switch.
- [ ] **After the website deploys: check the tab icon and the sign-in pages** (2026-12-23, issue #515).
  1. Open https://decantiwine.com in Safari and in Firefox, in light and in dark mode: the tab shows a wine glass. Browsers keep old icons, so use a private window if you see the old one. In Safari, also open https://decantiwine.com/privacy.html and choose File → Print: the preview is dark text on white with the logo.
  2. On an iPhone, ask for a password reset in the app and tap the link in the email: Decanti opens. Go back to the browser: the page it left is dark, with the Decanti logo and a red "Open Decanti" button. On Android, do that and also sign in with Google.
  3. Tell Claude what you saw. Claude ticks the two #515 lines in `docs/team/NATIVE_CHECKS.md`.
  Why: Claude can only test in Chromium. These pages are part of signing in, and a page without its style looks like a scam.

### Agent testers trial

- [ ] **Set up the testers repo and start the first run** (2026-12-22, the agent-testers pull request). About 10 minutes on your Mac; the exact commands are in `docs/team/agent-testers/README.md`, "Set-up".
  1. Make `decanti-testers` from the tool's template and run its `setup.sh` (read it first), giving it a token from `claude setup-token`.
  2. Set the spend cap per phone to $2, your call on 2026-12-22: `gh variable set MAX_BUDGET_USD --body 2`. That is up to $4 for a two-phone run. A phone that hits its cap stops before it writes its report, which is why $1 was too tight for 60 actions.
  3. Tell Claude the repo exists, so it can add Decanti's two phones and checks to it.
  4. Start the run with the `gh workflow run` command, then run `scripts/collect.sh <run id>` and send Claude the `runs/<run id>/` folder.
  Why: Claude can't create the repo, add its secrets or read the encrypted reports, and the run is what shows whether simulated iPhones can clear the large-text lines in the native checks queue.

### App Store listing (#421)

- [x] **Check the app name against trademarks** (2026-12-22, issue #421). The listing now uses "Decanti: Wine Journal & Cellar". Nobody has checked it against existing marks.
  1. Search "Decanti" and "Wine Journal" in the USPTO trademark search (tmsearch.uspto.gov), in the classes for software and mobile apps.
  2. If anything close turns up, tell Claude; the name is one `asc-ops` change to put back or alter.
  Why: a name conflict found after release means a rename, and the name is the strongest search field.
  **Done 2026-12-30** (Matt, USPTO search): no result for "Decanti".
- [x] **Decide on the name** (2026-12-30, #421). **Decided 2026-12-30:** Matt keeps "Decanti".
- [ ] **Tell Claude when Apple confirms the Small Business Program** (2026-12-22, found while reading prices for #421). App Store Connect shows first-year proceeds of $42.00 on the $59.99 yearly plan, a 30% cut. The company targets assume 15%.
  1. ~~Enrol.~~ You applied on 2026-12-29.
  2. Watch for Apple's confirmation email (Gmail or Yahoo) and tell Claude. Check again after the move to the company account that it carried over.
  Why: at 30% a yearly subscriber nets about $3.50 a month instead of $4.25, which changes how many subscribers the $10,000 target needs.

### Minimum version (#454)

- [ ] **Later: the same screen on Android** (2026-12-22, issue #454), on a Google Play internal build. Claude sets the block and gives the steps.
- [ ] **Later, only when an old build stops working: approve a minimum version** (2026-12-22, issue #454). Nothing to do now. Claude asks with the exact build number, following `mobile/MINIMUM_VERSION.md`; before you say yes, check that build has been public in that store for at least 24 hours. Why: a wrong number locks out everyone on that platform.

### Same-wine matching (#404)

- [ ] **Scan a few real menus or shelves before the next store build** (2026-12-22, PR #425). On a build that includes #425, signed in to an account with rated wines, scan 3 or 4 real menus or shop shelves, including at least one wine you have rated and some from the same grape or producer that you haven't.
  1. A wine you have rated says "In your cellar". A wine you haven't had never does.
  2. Save a white with no grape named (Chablis, Sancerre) and check its type is White. If the app can't tell, it opens the form and asks (left over from #537).
  3. Send Claude a screenshot of anything wrong, with the wine as it is saved in your cellar.
  Why: the new rules depend on how the AI scan splits the producer from the wine's name, and that has only been tested with made-up scan results.

### Support page (#440)

- [ ] **Point the store listings' support link at the new support page** (2026-12-22, issue #440).
  1. ~~Send one test message to info@decantiwine.com from another address~~ (done 2026-12-26: Matt sent one and saw it arrive).
  2. ~~App Store: change the support link~~ (done 2026-12-26: Matt approved it, and App Store Connect reads back `https://decantiwine.com/support.html`).
  3. Google Play: when the listing exists, put the same address in Play Console → Store settings → Store listing contact details → Website.
  Why: Apple requires a support link that gets people help. Only Google Play is left.

### Launch day

- [ ] **Switch on the store links the day the app goes live** (2026-12-20, issue #322, store links PR)
  Both links are already in the code (`src/brand.ts`): App Store `https://apps.apple.com/app/id6829230183` and Google Play `https://play.google.com/store/apps/details?id=com.northline.decanti`. Until a store is switched on, the website and share pages say "Coming soon" and show no button for it.
  1. When the App Store version is released (not just approved), open `https://apps.apple.com/app/id6829230183` on your phone and check it shows Decanti. Do the same for the Google Play link when Android is live. Each store goes live on its own; switch on only the ones that load.
  2. Tell Claude "the App Store (and/or Play) listing is live". Claude sets `APP_STORE_LIVE` / `PLAY_STORE_LIVE` to `true` in `src/brand.ts`, copies the URL into `data-app-store` / `data-play-store` on the six site pages, adds the store's official badge (accept the badge terms under "Website badges and icon (#515)" first: the site won't build without it), changes the home page's "Where can I get it?" answer from "coming soon" to "is on the App Store and Google Play" once both are live (the tests fail until all of this matches) and opens a pull request. Merge it.
  3. Redeploy the website: merging to `main` runs "Deploy to Cloudflare Pages" (GitHub → Actions). Check that run finished green, or start it by hand there with Run workflow. This also turns on the iPhone Smart App Banner.
  4. Nothing to redeploy for shared links: since #516 they open `share.html` and `top.html` on the website, so step 3 covers them. (The one-time function deploy that needed is done.)
  5. Check: open `https://decantiwine.com/` and a shared wine link on an iPhone. You should see the App Store badge on both (and no "Coming soon"), and tapping it should open the listing.
  Why: share pages and invites are how friends find Decanti; until this is done they have nowhere to send people, and switching on early would send them to a dead listing.

### Android icon switch

- [ ] **Check switching the app icon works on an Android phone** (2026-12-19, issue #343, first-launch fix PR)
  1. On an Android build with this change (internal track), open Settings → Account and pick the Red icon. The launcher icon should turn burgundy. The app may close once when you switch; that's expected.
  2. Reopen it from the launcher, then switch back to White: the default icon should return. Relaunch once more and check the app stays open.
  3. If the launcher icon ever vanishes, uninstall and install again, and tell Claude.
  Why: this PR changed how Android switches icons (Red used to switch itself off again straight after turning on), and the emulator run could only check a fresh install, not tapping through Settings.

### Codemagic

- [ ] **Optional: cap what Codemagic can charge** (2026-12-19, spend guard PR)
  Codemagic has no spending cap, and the guard only covers builds Claude starts (one at a time, 10 a day, $50 a month estimated). Your card is shared with other things, so a card limit isn't practical. If you want a hard cap anyway, either of these works:
  1. A separate virtual card with a monthly limit, if your bank or a service like Privacy.com offers one, used only for Codemagic.
  2. Keep Codemagic billing off, and turn it on only when you want an Android emulator check run. The free 250 Mac minutes a month work without it; with it off, Mac builds past 250 would stop instead of charging.
  Why: this is the only protection against a charge the guard can't see, such as a build you start yourself or a webhook.

### "How was it?" reminder

- [ ] **Check the "How was it?" reminder on your iPhone** (2026-12-19, updated 2026-12-26, issue #348)
  1. On a build with this fix, scan a menu and save one wine to Want to try. The app should ask once to send notifications; allow it.
  2. To see it without waiting a day: in Settings → Notifications on the phone, Decanti should be listed with notifications allowed. The reminder arrives at 10:00 the next morning ("How was it?"); tapping it should open that wine's log-and-rate form.
  Why: the reminder had never worked on a phone (the code failed silently before scheduling), so this is its first check on a real one. In the simulator, iOS now asks once, sets the reminder for the next 10:00 and cancels it when the wine is removed, so only its arrival and the tap are left.

### Privacy manifest

- [ ] **Check the privacy manifest after the next TestFlight upload** (2026-12-19, issue #323, privacy manifest PR)
  1. Build 131 was uploaded on 2026-12-29. Look for an App Store Connect email with "ITMS-91053" or "Missing API declaration" (it may go to your Yahoo address). If one comes, paste its list of APIs to Claude.
  2. ~~Fill in App Privacy.~~ Done 2026-12-29 from `docs/LAUNCH_READINESS.md` section 2. The manifest declares the same things, so keep them matching. If you answer differently (for example, location as coarse), tell Claude so the manifest can be changed to match.
  Why: Apple checks the app's own manifest at upload and can reject a build if it's missing an API reason or disagrees with the App Privacy answers.

### Basic scan offline

- [ ] **Check the basic (non-AI) scan works offline on your phone** (2026-12-18, issue #324, bundled OCR engine PR)
  1. On a TestFlight build with this change, use an account with no AI scans left, so scans use the basic scan: a free account that has used its 5 free AI scans, or a guest ("Try it first, no account needed") that has used its 2. Not the test account: it's Pro, so it always uses the AI scan. The scan button says "Scan the label" without "(AI)" once you're there.
  2. Turn on Airplane Mode. Add a wine → scan a label: the progress bar should run and fill in fields. Then Add → Scan a menu: it should read the menu text.
  3. If you can, do the same on an Android phone (internal track build).
  Why: the engine used to download from cdn.jsdelivr.net and now ships inside the app. Claude ran it offline in Chrome, but couldn't check the iOS WebView loading its worker from `capacitor://localhost` or an older iPhone without WebAssembly SIMD.
  **So far (2026-12-30, build 131, iPhone):** the menu part runs offline (Matt), so the bundled reader loads. It read that page badly, which is #1038, not this check. Left: which fields the label scan filled in, and Android.

### Collectors: bottles at home

- [ ] **About 4 weeks after launch, decide whether to build "bottles at home"** (2026-12-17, collector spec, `docs/COLLECTOR_SPEC.md`)
  1. Ask Claude to pull the "Retention by kind of user" numbers from PostHog (dashboard 15 in `docs/ANALYTICS.md`).
  2. Build it if `collection` is at least 20% of quiz answers and that group retains worse than `remember`, or hits the free limit without buying. Otherwise put it off.
  3. If building: decide the free/Pro split. The spec recommends Pro, with bottle counts on 5 wines free (see "Free and Pro").
  4. While you're editing the App Store text for the 20-wine change, check it doesn't promise bottle counts or drink windows: the app doesn't have them yet.
  Why: about 3 days of work touching the add-wine flow, and worth it only if collectors are a big enough group.

### Taste quiz: "What brings you to Decanti?"

- [ ] **Check the new first quiz question on a TestFlight build** (2026-12-15, user-intent question, PR #311)
  1. On a build from after PR #311: Settings → Taste quiz. The first screen should ask "What brings you to Decanti?" with four answers, and one tap should move on to "What do you usually reach for?" (2 of 11).
  2. In PostHog → People, find your Supabase user id: the person should have `user_intent` set to the answer you tapped, and there should be a `user_intent_set` event.
  **Steps 1 and 2 done 2026-12-30** (build 131, iPhone): the question came first, and "Remember wines I've liked" reached PostHog as the event `user_intent_set` and as the person's `user_intent`. Only step 3 is left, and it waits for real users.
  3. Once real users arrive, ask Claude to add the "Retention by kind of user" chart (`docs/ANALYTICS.md`, dashboard 15) to the launch dashboard.
  Why: the answer only reaches PostHog from the real app, and the retention split is the reason the question exists.

### App Store Connect access for Claude

- [ ] **Optional: lower the asc-ops key from Admin to App Manager** (2026-12-14, App Store Connect access task; updated 2026-12-19)
  1. ~~Merge the `asc-ops` PR~~ Done: Claude ran `asc-ops` from `main` on 2026-12-19.
  2. ~~Find the key's role~~ Probed 2026-12-19 (Codemagic build 6b26c682, reads only): the key could list apps, bundle IDs, subscription groups, the app's price schedule and **Users and Access**. Apple lets only Admin keys read users, so the key is almost certainly **Admin**. It can therefore make any change you approve.
  3. If you want least access: App Store Connect → Users and Access → Integrations → App Store Connect API, find the key Codemagic uses (`decanti_asc` in Codemagic → Team settings → Developer Portal). Keys can't change role, so you'd generate a new **App Manager** key, swap it into `decanti_asc` in Codemagic, then revoke the old one. App Manager still covers prices, offers, TestFlight and releases, but not the weekly installs report (#538): Apple gives that only to Admin, Finance, or Sales and Reports keys. Start the [installs report](#where-installs-come-from-538) before swapping, and tell Claude, so it can keep a way to read it.
  Why: an Admin key on a build machine can also manage users and their access; App Manager is enough for everything Claude asks to do.

### Apple Developer, Xcode and Codemagic

- [ ] **Set up the home-screen widget** (2026-12-12, phase 2 features PR #302)
  Follow `mobile/WIDGET_SETUP.md`: create the App Group and the widget's App ID in Apple Developer, add the Widget Extension target in Xcode with the ready-made `ios/DecantiWidget/DecantiWidget.swift`, and add its provisioning profile in Codemagic. Then tell Claude, who adds the small native piece that feeds it.
  Why: a widget needs a new signed app extension and an App Group, which only the account owner can create; adding them from code alone would break TestFlight signing.

### Company and store accounts

- [ ] **Set up Lowcountry Labs Software LLC and publish Decanti under it** (2026-12-12, legal checklist review, PR #305; name chosen 2026-12-13; steps expanded in PR #306)
  Goal: neither your name nor your home address on the store pages or the state record. About 3–5 weeks end to end; about $300 to start and $130–$250 a year. Do it in this order, because each step needs the one before. Prices and links were checked on 2026-12-13; confirm prices at checkout.

  **Status, 2026-12-17:** done: 1 (name), 2 (domain), 3a (mailbox approved), 3b (**LLC approved by South Carolina 2026-12-15**), 7 (email, website). Articles downloaded; 4 (operating agreement) signed 2026-12-15 and uploaded to Northwest, with the Decanti app and $500 cash as the capital contribution (deposit the $500 once the bank account is open). 5 (EIN) done 2026-12-16: county Berkeley (physical location is home), mailing address the iPostal1 box; keep the CP 575 letter with the Articles. Next, in order: the business-use Form 1583 in 3a (notary; before D-U-N-S), Then D-U-N-S (8), Apple (9), Google Play. 6 (bank): done 2026-12-17, Bluevine standard business checking (held at Coastal Community Bank); $500 initial capital contribution sent; bank resolution on pages 7–8 of the operating agreement filled in and signed (keep it with the Articles; check the bank's address on it against a Bluevine statement). Move business bills to the Bluevine debit card as they renew. Cloudflare registrant Organization set to the LLC 2026-12-16. Business phone set up 2026-12-16 (step 7).

  **1. Confirm the name with the state**: done 2026-12-13.
  - Searched 2026-12-13 at https://businessfilings.sc.gov/BusinessFiling/Entity/Search: the only near-match is **Lowcountry Labs, LLP, which has expired** (formed 2020). "LowCountry Labs and Medical Courier LLC" and "Low country lab services llc" are active but have different names. ("Low Country Apps, LLC" is active since 2016, so Lowcountry Apps was ruled out.)
  - **Decided 2026-12-13: Lowcountry Labs Software LLC.** Northwest's name check flagged "Lowcountry Labs LLC" because South Carolina keeps a dissolved entity's name protected for 120 days to 2 years, and "LLC" vs "LLP" isn't enough of a difference. "Software" makes it distinct and still matches lowcountrylabs.app. Use the full name, spelled exactly, on every formal form (EIN, bank, D-U-N-S, Form 1583, Apple, Google); "Lowcountry Labs" is fine for the website and emails.
  - Optional: search the USPTO for software trademarks at https://tmsearch.uspto.gov.

  **2. Buy the domain**: done 2026-12-13, active with auto-renew on: **lowcountrylabs.app** at Cloudflare Registrar ($8.20 the first year, then $14.20 a year; privacy included). Confirm the verification email within 15 days. Once the LLC exists, set the registrant Organization to Lowcountry Labs Software LLC (Cloudflare, Domain Registration, Manage). Apple's organisation membership wants a public website and an email on the company's own domain (https://developer.apple.com/programs/enroll/).

  **3a. Get a Charleston business address with a suite number** (before filing; about $10–$25 a month). Signed up 2026-12-13: **iPostal1, 78 Folly Road Blvd, Ste B9 #1439, Charleston, SC 29407-7551** (USPS's standard spelling, checked 2026-12-16; use it exactly for D-U-N-S, Apple and Google, writing "Ste B9 1439" where a form refuses #). USPS flags it as a commercial mail receiving agency, so D&B or Apple may ask for more proof: send the Bluevine bank letter and the Articles first, and fall back to a virtual office only if they still refuse. Always include "#1439", or mail can be returned. It's a Standard location, paid monthly; switch to yearly once D-U-N-S and Apple accept it. USPS Form 1583 (personal use) notarised 2026-12-13; **mailbox approved 2026-12-15**. Until the business step below is done, address mail to "Lowcountry Labs Software LLC, c/o" your name.
  - [ ] **City of Charleston business license and Home Occupation Application** (added 2026-12-20, LLC setup). Daniel Island is inside city limits, and the City says "Any home occupation within the City of Charleston limits requires a Home Occupation Application & Business License" (charleston-sc.gov/138/Home-Occupation). Apply online in the City's Customer Self-Service portal (charleston-sc.gov/css: Licenses, pick the application, Apply), or with the Business License Application and Home Occupation Application PDFs from charleston-sc.gov/134. Choose NAICS 511210 (software publishers; 513210 in newer lists). That code is in the City's special class 9.8 (City Code ch. 17, as published 2025-10-24): $10 minimum on the first $2,000 of gross income, then $0.55 per $1,000 up to $1 million; the City says it adjusted fees for the 2027 license year, so confirm the figure on the application. First-year fee is based on projected gross for the rest of the calendar year. Licenses expire April 30; renewal fee due May 1, payable by May 31, with penalties after. Questions: Permit Center, (843) 724-3711, Businesslicense@charleston-sc.gov. **Status 2026-12-30:** applied online, with both City forms attached. Next: pay the invoice the City emails to admin@lowcountrylabs.app once it approves (Claude watches that inbox). No email in a week or so: call. Once you have the license, put the April 30 renewal in your calendar. Why: operating without one risks back fees and penalties, and some verifiers ask for it.
  - [x] **Add the LLC to the mailbox**: done 2026-12-22. Mailbox upgraded to Business Green Plan 30 Yearly ($149 a year, renews 2027-12-20). iPostal1 support (ticket 3357453) confirmed no new Form 1583 is needed and Lowcountry Labs Software LLC is cleared to receive mail at #1439; keep that email as proof.
  - Northwest's own suite addresses (Full Identity) aren't offered in South Carolina, and their shared agent address won't verify for D-U-N-S, Apple or Google (Northwest confirmed on 2026-12-13). So the business address comes from a separate provider in Charleston.
  - Start with a virtual mailbox (iPostal1 or Anytime Mailbox, Charleston location; or a UPS Store mailbox). Expect USPS Form 1583 with an online notary, which takes a day or two. If D&B, Apple or Google rejects it as a virtual mailbox, move up to a virtual office (Regus or Davinci Virtual, about $50–$100 a month), which comes with a service agreement as proof.
  - Use this address for: the organizer's address, the principal office if South Carolina won't take Northwest's, the EIN, the bank, D-U-N-S, Apple, Google and the website. Never use your home address.

  **3b. Form the LLC with Northwest Registered Agent**: submitted 2026-12-13, waiting on the state (total $164: $39 package with the first year of agent service included, plus the $125 state fee, which is $110 plus a $15 online fee; then about $125 a year)
  - **Submitted 2026-12-13**, standard processing (Northwest sends it to the state by 2026-12-17). The filing uses Northwest's Rivers Ave address as principal, mailing and registered agent address; member-managed, with you as sole member (not printed). Waiting on state approval, then download the Articles from Northwest, Documents.
  - Start at https://www.northwestregisteredagent.com/llc/south-carolina. Single member, member-managed. **Turn off "South Carolina Renewal Service"** ($100 plus fees for a report an ordinary SC LLC doesn't file) and skip the add-ons (EIN, phone, S corp election, publication, certified copy, hosting, Full Identity, office lease).
  - Northwest is the registered agent, so its address is the registered office and your home address isn't on the filing. Its Privacy by Default and mail scanning are included.
  - **Organizer:** the review page had no organizer field. If Northwest sends a document to sign, sign it. Your name would then appear only on this filing, which isn't shown on the store pages.
  - **Designated (principal) office:** Northwest's registered agent address. Northwest confirmed on 2026-12-13 that South Carolina allows it; a later change uses a Notice of Change form, not an amendment. Members aren't printed on the South Carolina Articles (Northwest confirmed); your member details stay in the operating agreement and Northwest's records. As member-managed, no managers are listed.
  - Ask to see the draft Articles before they file. Approval usually comes within a few business days. Save the filed **Articles of Organization** PDF, because every later step asks for it.
  - Doing it yourself instead: file at https://businessfilings.sc.gov and pay for a registered agent separately. It isn't cheaper, because Northwest's first year of agent service is included.

  **4. Sign a single-member operating agreement: done 2026-12-15.**
  - Use Northwest's free template, which comes with formation, or any South Carolina single-member LLC template, or ask Claude to draft one for Lowcountry Labs Software LLC. Fill in the company name, you as sole member and owner of 100%, and that profits go to you. Sign it and keep it with the Articles. It's not filed anywhere, but banks ask for it.

  **5. Get an EIN: done 2026-12-16.**
  - Apply at https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online, open Mon–Fri during the IRS's online hours. Choose Limited Liability Company, 1 member, located in South Carolina, reason "Started a new business". Use the 3a business address as the mailing address; you're the "responsible party" with your SSN, which isn't made public.
  - Download the **CP 575 confirmation letter** at the end; it isn't easy to get again. Never pay a third-party site for an EIN.

  **6. Open a business bank account** (usually free)
  - Bring the Articles, the EIN letter, the operating agreement and your ID. A local bank or credit union, or an online one such as Mercury, Relay or Novo, works. Order a business debit card.
  - From now on, every app payout and every app cost goes through this account. Mixing personal and business money is the main way to lose the LLC's protection.

  **7. Business email, phone and website**
  - **Email: done 2026-12-14.** Zoho Mail on lowcountrylabs.app. The account is **admin@lowcountrylabs.app** with **hello@** as an alias, display name "Lowcountry Labs", your personal Gmail as the recovery address. Cloudflare has the MX, SPF and DKIM records (added by Zoho's automatic setup) and a DMARC record (`_dmarc`, `p=none`). Tested both ways. Left to do:
    - Two-factor sign-in: on since 2026-12-29, confirmed in Zoho. Plan confirmed as **Mail Lite 5 GB, yearly, renews 2027-12-14** (move billing to the business card from step 6 before then).
    - Use admin@ for Apple, Google Play, D&B, the bank, the IRS, Northwest, iPostal1, Cloudflare and Codemagic; use hello@ on the website and as the public contact.
  - **Phone: done 2026-12-16.** Google Voice on your personal Google account (the new business Google account was refused twice): **(843) 732-0817**, verified with your mobile. Use it as the public business number for D&B, the EU App Store trader details and Google Play. Set call forwarding and screening, a "Lowcountry Labs" voicemail greeting and voicemail transcripts by email if you haven't. Make a call or send a text every couple of months, or Google can reclaim it. Don't use it for security codes; keep your real mobile for two-step sign-in.
  - **Website: live 2026-12-15 at https://lowcountrylabs.app** (and www). Repo RiddellMatt/lowcountrylabs-site (private); Cloudflare Pages project `lowcountrylabs-site`; every push to `main` deploys through GitHub Actions using the repo secret `CLOUDFLARE_API_TOKEN`. Cloudflare also has a user API token "lowcountrylabs site deploy" (Pages edit, no expiry) saved on this Claude environment for checks; delete it in Cloudflare (My Profile, API Tokens) if you'd rather Claude not have it.

  **8. Get a D-U-N-S number** (free; Apple says allow up to 5 business days, Google says up to 30 days)
  - **Requested 2026-12-23** through Apple's D-U-N-S lookup, with the USPS spelling of the mailbox address, (843) 732-0817, lowcountrylabs.app and admin@lowcountrylabs.app. Waiting on D&B's email with the 9-digit number (expect early January with the holidays). Answer unknown calls in case D&B phones to verify; if they ask for proof, send the Articles, the EIN letter and the Bluevine letter. Apple can take 2 more business days to recognise a new number.
  - **2026-12-29:** D&B asked for proof. You sent the Articles, the EIN letter and the Bluevine letter from admin@ the same day. Waiting for their answer there.
  - **2026-12-31: done.** D&B created the number; it is in their email to admin@ ("Resolved Inquiry"). It can take about 2 business days before Apple recognises it. Their record lists the legal form as "Corporation", though the company is an LLC. The name and address are right. If Apple or Google objects, ask D&B to correct it.
  - Use Apple's lookup tool: https://developer.apple.com/support/D-U-N-S/. If the company isn't found, it links to Dun & Bradstreet's free request for Apple developers. Don't pay D&B for faster processing.
  - The legal name and address you give D&B must match the Articles exactly, including "LLC", and use the 3a business address. Apple and Google read the name and address from D&B, so any later change happens at D&B first.

  **9. Apple: convert to an organisation account, then fill in business details**
  - Request the conversion at https://developer.apple.com/contact/ under Membership and Account, then Account Updates and Renewals. Say you want to convert your individual membership to an organisation membership for Lowcountry Labs Software LLC, and include the legal name, D-U-N-S number, legal address, business phone and website. Say you're the owner with authority to sign for the company. Apple doesn't accept DBAs or trade names, only the legal entity.
  - Your apps, App Store Connect records and TestFlight builds stay with the account. Once it's done, make a TestFlight build to confirm Codemagic signing still works. Developer forum reports say the seller name on the App Store can take a little while to switch.
  - Then in App Store Connect (https://appstoreconnect.apple.com), Business: replace the tax form with a **W-9 for the LLC with its EIN**, change the bank account to the business one, and under **Compliance, Digital Services Act**, declare that you're a trader with the business address, phone and email. Apple's guide: https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-compliance-information. Apps without trader status aren't offered in the EU.

  **10. Google Play: organisation account under the LLC**
  - Create a new developer account as an **organisation** at https://play.google.com/console/signup ($25 once). It needs the D-U-N-S number, business email and phone, and a website. Requirements: https://support.google.com/googleplay/android-developer/answer/13628312.
  - Set up its payments profile as a business, with the EIN and the business bank account.
  - If Decanti already exists on your personal Play account, transfer it once the new account is verified: https://support.google.com/googleplay/android-developer/answer/6230247. Integrations (service accounts, API access) don't move: after the transfer, reconnect RevenueCat (https://www.revenuecat.com/docs/revenuecat-support/common-tickets/update-after-developer-account-transfer) and Codemagic's Play upload key. If it isn't on Play yet, create it in the new account and skip the transfer.

  **11. Update the other services**
  - **AdMob:** set the payments profile to the business, with the EIN and business bank, under Payments. Google doesn't always let an individual profile change to a business one; if it won't, it'll offer a new profile.
  - **RevenueCat, Supabase, Codemagic, the domain registrar:** change billing to the business card and the account's company name to Lowcountry Labs Software LLC where offered.

  **12. City of Charleston business license** (renewed every year)
  - Inside Charleston city limits, a home-based business needs the **Home Occupation Application & Business License**: https://charleston-sc.gov/138. Send it by email to businesslicense@charleston-sc.gov, by mail, or in person at the Permit Center, 2 George Street (843-724-3711). Ask them whether it can be filed online. Renewals are online through the city's Customer Self Service portal.
  - Outside city limits, check with your county or town instead.

  **13. Legal pages name the company: done 2026-12-15.** The terms and privacy policy now say Decanti is made by Lowcountry Labs Software LLC, a South Carolina LLC. The contact stays info@decantiwine.com (no address). The bundle ID `com.northline.decanti` stays: it can't change, and users never see it. Live once this branch merges and the site deploys.

  **Ongoing**
  - Renew the registered agent and the city license each year. South Carolina has no annual report fee for an ordinary LLC.
  - Taxes: the LLC's profit goes on your own federal return (Schedule C) and South Carolina return. Once there's profit, pay quarterly estimated taxes.
  - Federal beneficial ownership (BOI) reports no longer apply to US-formed companies (FinCEN, March 2025: https://www.fincen.gov/boi).
  Why: this keeps your name and home address off the store pages and state records, and keeps the app's money and legal risk separate from yours. It's easiest before launch, while there's little to move, and the EU App Store won't offer the app without the trader details. Not legal or tax advice; a short call with a local accountant before you file is worth it.

### iPhone and Android: on the TestFlight build from #301 (started 2026-12-12)

The iOS build from #301 finished and uploaded to TestFlight on 2026-12-12. Android hasn't been built: ask Claude when you want it. You start builds by asking; automatic builds on push are off by choice. When you're happy with a build, submit it for App Store review.

- [ ] **Release fixes** (2026-12-12, release plan PR #297; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. Offline saves: sign in, Airplane Mode on, add a wine and delete another, force-quit and reopen: both changes show. Airplane Mode off and reopen: they're in your account. **Done on iPhone 2026-12-30** (build 131): the wine added offline and the one deleted offline both reached the account.
  2. Google and Apple sign-in still work (no blank page).
  3. More, then any settings page: the More list slides a little left under the new page and back on Back.
  4. Scroll the cellar, switch to Stats and back: same place. Tap Cellar again: scrolls to the top. **Done on iPhone 2026-12-30.**
  5. Delete a throwaway account with a wine photo: the photo URL no longer opens.
  6. Android: AdMob banners and wine photos still load.
  7. Forgot password: the keyboard offers the code from Mail, it fills all six boxes; a wrong code turns them red and shakes. **Done on iPhone 2026-12-30**, except that nobody noted whether the keyboard offered the code.
- [x] **Button feedback** (2026-12-12, PR #300):
  1. Tap a wine's heart: it pops with a light tap; unfavouriting gives neither.
  2. More, then Push notifications: iOS-style switches; tapping the text or the switch flips it with no blue flash; with "Allow push notifications" off, the others are greyed out.
  3. Social with no friends: Copy link shows "Copied" for about 1.5 seconds and the link pastes.
  **Done on iPhone 2026-12-30** (Matt, build 131).
  Why (both phone groups): haptics, native transitions, offline storage and code autofill only show on a real phone.

### iPhone: on a build from after PR #302

The build started 2026-12-12 at 21:37 UTC is from #301, so these need the next build: ask Claude to start one. The server side is already live (2026-12-12): the phase 2 migrations are applied, `register-push-token`, `send-dinner-nudges` and `top-list` are deployed, and the `dinner-nudges` cron job runs hourly on Fridays and Saturdays UTC.

- [ ] **Phase 2 features** (2026-12-12, PR #302; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. **How was it?** Scan a wine list and save a wine to Want to try. Allow notifications if asked. The next morning at 10 a "How was it?" notification should arrive; tapping it opens the form to log and rate that wine. To test sooner, set the phone's clock forward a day.
  2. **Friday dinner reminder:** More, then Push notifications: turn on "Friday dinner reminder" and save. On Friday at 6pm local time a push should arrive; tapping it opens the Add tab.
  3. **Siri:** say "Hey Siri, scan a wine list in Decanti", or find "Scan Wine List" in the Shortcuts app. Decanti should open on the Add tab.
  4. **Swipe-back:** on a settings page, drag from the left edge slowly: the page follows your finger. Let go early and it springs back; go past about a third, or flick, and it goes back.
  5. **Wine details (iOS 18+):** tap a wine: its card should grow into the details sheet. Closing still slides the sheet down.
  6. **Pick 3 wines:** on a fresh account with an empty cellar, tap "Pick 3 wines you've loved", pick three, score them and add them.
  7. **Share my top 10:** under the tried list, tap "Share my top …" and open the link on another phone: a page with the list and download buttons.
  8. On an iPhone SE, the cellar should show the first two wines without scrolling.
  **Done 2026-12-30** (build 131, iPhone, Matt): 4, 5, 6 and 7 work. 3 works from the Shortcuts app but not by voice (#1040). The shared link in 7 works but shows a server address (#1039). Left: 1, 2 and 8.
  Why: notifications, Siri, gestures and the card animation only run on a real phone. The Friday push is off unless someone turns it on, because Apple treats it as a promotion.

### iPhone: on any TestFlight build from #292 on

- [x] **Gamification** (2026-12-11, PRs #272, #273, #276), signed in:
  1. Profile, then Badges, then "How badge tiers work": five tiers and the goals.
  2. Passport: the December "Bubbles" challenge shows progress without a Join button.
  3. Log two wines for the same night, answer "Which did you like more?", and check the XP toast after saving.
  **Done 2026-12-30** (Matt, build 131).
- [x] **Taste quiz** (2026-12-11, taste quiz PR): Settings, then Taste quiz. Answer White, Dry, Zesty, Sweet and milky coffee; the result should read as dry whites with dry white grapes. An account that took the old quiz shouldn't show "sweet" unless it picked Sweet. **Done 2026-12-30:** Matt finished the quiz on build 131 with other answers (reds and whites, dry), and it saved as dry. The sweet and milky coffee case is held by `scripts/taste-quiz.test.ts`, which passes; the quiz's code is the same in build 131.
- [ ] **Cellar and White theme** (2026-12-12, cellar fixes PRs #289–#292), in the White theme:
  1. Scroll the cellar: no dark shade under the status bar.
  2. Open a wine: Edit, Share and Delete have a clear gap above the tab bar; same for Add to cellar and the Pro sheet's button.
  3. Drag the filter chips up and down: the row only scrolls sideways.
  4. Signed in, tap a wine's heart: no points toast.
  5. Phone in dark mode, app on White, force-quit and reopen: light glass tab bar, terracotta selected tab, no black band. Check with Reduce Transparency on and off.
  **So far 2026-12-30** (Matt, build 131): 1, 3, 4, 5 and the wine details' buttons are right. Seen once: the details sheet too high after fast scrolling (#1044). With Reduce Transparency on, 5 is right too. Left: the gap under Add to cellar and the Pro sheet's button.
- [ ] **Server-side checks (any build)** (2026-12-12, launch checks and security audit PRs; Claude checked 1, 3 and part of 5 on 2026-12-19):
  1. ~~Enter a wrong Pro code six times~~ Passed 2026-12-19 on `redeem-pro` v31, signed in as the free test account (the Pro one's password wasn't in that session): tries 1–5 said "That code is not valid.", try 6 "Too many tries. Try again tomorrow." (429). On a phone, check only that the app shows those messages.
  2. With a friend account, unlock a badge: the friend gets "… earned 🍷 First Pour" in the feed and as a push. Then check your profile, friends list and avatar upload still load.
  3. ~~Guest sign-in~~ Passed: two guests signed in on 2026-12-16 and 2026-12-17 (anonymous users in `auth.users`).
  4. ~~Share a wine and open the link in a private browser window~~ Replaced by the #516 lines in `docs/team/NATIVE_CHECKS.md`: the link showed raw HTML.
  5. Password reset email: tap Forgot password? with your email. An email from Decanti should arrive (check spam the first time) with a 6-digit code. Server side passed 2026-12-19: a reset for the free test account went out through SMTP with no error (`recovery_sent_at` set). **Done 2026-12-30** (Matt, build 131): the email arrived and the code set a new password.

## Parked

## Done

- [x] **Supabase: apply the migration for email sign-ups, with Claude in the chat** (2026-12-31, #1049). About 5 minutes, once its pull request is merged and before Confirm email goes on. Say in the chat that `20270115_new_email_drops_earlier_password.sql` may be applied and stay there while Claude does it; Claude runs the check at the top of the file before and after, and you sign up once by email, with an address you own, to see that today's sign-up still works. It does nothing while the setting is off. Why: the app relies on it once people confirm their address with a code. **Done 2027-01-01:** you approved it in chat, Claude applied it and its check passed (`triggers` 1, `enabled` true). A new email sign-up on a throwaway address still works: signed up, signed in with the password, then deleted.
- [x] **1. Say OK to the migration** (2026-12-31, #1030). Reply "apply the leftover guests migration" in chat and stay there while Claude applies `supabase/migrations/20270114_leftover_guests.sql` and checks it. It keeps the record of a move for longer, stops the photo clean-up for a banned guest or account, adds a trigger so the database itself notes when a wine is added or changed, and adds two functions that only say which guests are due. It deletes and changes no row when applied. After the merge and the migration, Claude deploys `clean-scan-uploads` and `delete-account`. Why: without it the daily job has nothing to go by. **Done 2027-01-01:** you approved it in chat and its check passed. `clean-scan-uploads` is live as version 9 and `delete-account` as version 16, both checked with real calls.
- [x] **2. Read the new words before the merge** (2026-12-31, #1030 and #1023; reworded 2027-01-01 after QA). The spec gave only the first sentence. The second is new and needs your OK. Both go live with the merge, on the privacy page under "How long we keep it" and on the delete-account page under "What stays": "If you bring all of a guest account's wines into another account, we delete the guest account, and any link it shared, 30 days later. We keep it if we can't confirm that every wine and photo is still in the other account, if the guest account has Pro or is used again, or if a report or a suspension is involved." The delete-account page no longer adds "as long as that other account still exists": the second sentence covers it. Say so if you want other words. Why: they are public promises, and have to be live before step 4. **Done 2027-01-01:** you approved the words in chat.
- [x] **1. Say OK to a test on one throwaway guest** (2026-12-31, #1030). Reply "test the leftover guests" in chat. Claude makes a new guest, brings its wine into the free test account, dates that one record back 31 days in the database, and shows you the dry run's count: 1 due, 0 deleted. Why: no guest had been moved yet on 2026-12-31, so without a test the dry run has nothing to count for its first 30 days. **Done 2027-01-01:** you approved it in chat. The real daily job answered "due 1, deleted 0", and the guest and its wine are still there.
- [x] **2. Say OK to the "same values" migration** (2027-01-02, [#1095](https://github.com/RiddellMatt/WineRankingApp/issues/1095)). Reply "apply the same values migration" in chat and stay there while Claude applies `supabase/migrations/20270116_leftover_guest_same_values.sql` and runs the check written in it, before and after. It replaces one function that only reads, and deletes and changes no row. Why: with the version that is live now, a change a guest made to a wine could, in a rare chain of events, be deleted while the only other copy is on their phone. Afterwards a guest is only deleted while the other account holds every one of their wines with the same values. It has to be in before step 3. **Done 2027-01-01:** you approved it in chat. Applied before the merge of #1131; its check passed before and after, and no wine changed.
- [x] **Look through the list of email accounts** (2026-12-30, #931, night shift). Matt said in chat on 2026-12-30 that he knows every account, so no clean-up is needed.
- [x] **Make one Sandbox purchase from "Go Pro, import all"** (2026-12-29, issue #877). On TestFlight build 131 or later; about 5 minutes. TestFlight purchases are free.
  1. Ask Claude in chat for the test spreadsheet (30 rated wines) and save it to Files on the iPhone.
  2. In Decanti, make a new account, so it is on the free plan.
  3. More, "Import your wines", "Choose file", and pick the spreadsheet.
  4. Tap "Go Pro, import all", start the purchase, and cancel in Apple's sheet. Close the Pro sheet. The list of wines should still be there, with nothing added to the cellar.
  5. Tap "Go Pro, import all" again and buy. It should say "Added 30 wines", and the cellar should have each wine once.
  6. Tell Claude what you saw, with a screenshot if anything differs.
  Why: someone who pays from this button used to get none of their wines. It is tested with a stand-in store only; Apple's real purchase sheet needs a phone and a tap from you.
  **Done 2026-12-29:** worked on build 131 for Matt, cancel first and then buy. In the database the new account is Pro and has 30 wines, each once. RevenueCat shows the test subscription from 2026-12-26 was still active and moved to the new account, so this was not a first-time purchase on that Apple ID; `purchase_completed` arrived and the import ran after it.
- [x] **Turn on GitHub's secret scanning and dependency alerts** (2026-12-29, issue #595). At a computer; about 3 minutes, free for a public repo.
  1. Open the `WineRankingApp` repo on GitHub, then Settings, then the code security page in the left menu ("Advanced Security" or "Code security").
  2. Turn on "Dependabot alerts". Leave "Dependabot security updates" off, or it opens pull requests by itself.
  3. Turn on secret scanning ("Secret Protection"), then "Push protection" under it.
  4. Tell Claude it's done. A session checks the settings and goes through any alert.
  Why: the repo is public, and all of these were still off on 2026-12-29. A key committed by mistake would be visible at once, and nothing would warn us.
  **Done 2026-12-29:** secret scanning, push protection and Dependabot alerts are on, and automatic security updates are off (read through GitHub).
  The first secret scan showed no alerts (Matt, 2026-12-29). Dependabot lists 16, none in the app people install (#609).
- [x] **Say "merge #889" in a chat, or press Merge on GitHub** (2026-12-29, night shift, #648). Pull request #889 adds four simulator flows on the stand-in server (`friend-request-fails` for #614, `way-in-unreachable` for #452 A, `unsent-comes-back` for #524, `photo-unreachable` for #447), their tests, and the guide's section 7. Test tooling only: QA found the release build byte for byte the same. The approval gate labelled it `gate:auto` at `41cf7ea6`; it waits for you only because `mobile/` and the flow files are yours to merge. Nothing to apply or deploy. Why: until it merges, the flows can only be run from the branch.
- [x] **Say whether the remaining simulator runs may go ahead** (2026-12-29, night shift, #648; updated 5:30am). One of #889's four flows has run: `friend-request-fails` passed on iOS 16.4 in 9.1 Mac minutes (Codemagic build `6b33653f1c40c6dca8259c33`), which settles #614's check. Three remain (`way-in-unreachable`, `unsent-comes-back`, `photo-unreachable`), each its own build of about 9 to 19 minutes, so 30 to 55 in all, more than one standing 25-minute batch. Draft #892 queues three more flows (`offline-welcome`, `offline-badge`, `pro-sheet`, four builds); it is still in review, so those wait for its gate. Say "run the #889 flows" in a chat to allow the three one after another. Why: these runs settle parts of #452 A, #524 and #447 without your phone.
- [x] **1. Make a Resend key that can only send** (2026-12-28, #617). In Resend, open Domains and check that `decantiwine.com` itself says Verified; if only a subdomain is listed, stop and tell Claude which, because the alert is sent from reports@decantiwine.com. Then API Keys > Create API Key: name `report-alert`, permission "Sending access", domain `decantiwine.com`. Copy the key. Never paste it into a chat. Why: a key that can only send can't read or change anything else in Resend.
  **Done 2026-12-29:** key made.

- [x] **2. Save the key in Supabase Vault** (2026-12-28, #617). In the Supabase dashboard: Integrations > Vault > Add new secret, name exactly `report_alert_resend_key`, value the key from step 1. Nothing changes yet. Why: without it a report is saved but no email is sent.
  **Done 2026-12-29:** saved; checked by name only.

- [x] **3. Reply "apply the report alert migration", and stay in the chat** (2026-12-28, #617). Claude checks that the Vault secret exists, by name only, applies `20270109_report_alert.sql`, and checks that no app account can run the new function or read the key. Then it sends one report between the two test accounts. Why: today nothing tells you about a report, and App Review expects quick action on them.
  **Done 2026-12-29:** migration applied and read back; no app account can run the function.

- [x] **4. Say whether the test email arrived** (2026-12-28, #617). It should reach info@decantiwine.com within 5 minutes, from "Decanti reports"; look in spam too. Claude then deletes the test report. Why: the database can't see whether Resend accepted the email, so only your inbox proves it works.
  **Done 2026-12-29:** it arrived. The test report was deleted.
- [x] **Read the settings Claude can't see** (2026-12-24, issue #594 pull request). About 15 minutes. Change nothing; send Claude the values or screenshots, never a secret itself.
  1. Supabase → Authentication → Sign In / Providers → Email: shortest password, "Confirm email", and how long the email code works.
  2. Supabase → Authentication → Rate Limits: every number. Then Sessions: time limits. Then Multi-Factor. Then Attack Protection: CAPTCHA.
  3. Supabase → Authentication → JWT settings: how long an access token lasts.
  4. Supabase → Edge Functions → Secrets: the names only, and whether `FREE_SCAN_DAILY_CAP` is there.
  5. Supabase → Database → Backups: how many days are kept.
  6. RevenueCat → Integrations → Webhooks: that an Authorization header is set (yes or no).
  7. Codemagic → the app → Environment variables: the names in `decanti_env`.
  8. App Store Connect → Decanti → App Privacy: what is filled in today, and under Pricing and Availability, which countries.
  The AI scan tier has its own item (issue #597), and the ad consent messages are in Google's ad consent messages.
  Why: the security pages say "not checked" for each of these.
  **Done 2026-12-29:** Matt sent every value, and they go into `docs/security/` in their own pull request. Matt also raised two limits (emails to 100 an hour, new guests to 30 an hour) and set the App Store to the United States only.
- [x] **Import your Vivino zip in the app** (2026-12-29, issue #231, to-do session). About 5 minutes, on TestFlight build 131 or later.
  1. Save the zip from Vivino's email to Files, without unzipping it. Never put it in the repo or an issue: the repo is public.
  2. In Decanti, open Settings, "Import your wines", and choose the zip. The preview should find 3 wines with your ratings.
  3. Finish, check the cellar, then import it again: nothing should be added.
  4. Tell Claude what you saw. A sparkling rosé may show "Rosé" as its grape; that one is known.
  Why: the import code reads this file, but nobody has tried it through the iPhone's file picker.
  **Done 2026-12-29:** imported on the iPhone (build 130) into the test account. All 3 wines are there with the right ratings, notes and types (read in the database). Not repeated on the phone: a second import, which the import code handles in a test with the same file.
- [x] **Match the App Privacy answer to the new data** (2026-12-25, issue #538). About 3 minutes, at a computer, before the build with #538 goes to review.
  1. App Store Connect → Decanti → App Privacy → **Usage Data → Advertising Data**. If you haven't filled in App Privacy yet, use `docs/LAUNCH_READINESS.md` section 2, which includes this.
  2. Under what it's used for, keep **Third-Party Advertising** and add **Analytics**. It stays linked to the user. Leave the tracking answer as it is.
  Why: the app now records which ad or link led to an install, next to the account. Apple can reject a build whose answers leave data out.
  **Done 2026-12-29:** all 12 data types were filled in, checked by screenshot against `docs/LAUNCH_READINESS.md`, and published by Matt.
Added 2026-12-28 by the engineer (issue #802). If two phones send the same badge or journey at the same moment, friends could see it twice and be told twice. It hasn't happened yet. The fix is one small migration; it needs no app build.

- [x] **OK the double-entry migration** (2026-12-28, #802), once its pull request has merged. Tell Claude in chat, "apply the double-entry migration", and stay in the chat while it runs, about 2 minutes. Claude does the rest:
  1. Runs the read-only check written at the top of `20270110_activity_guard_lock.sql`. If the live function isn't the one the file expects, Claude stops and tells you.
  2. Applies the file. It replaces one function and changes no stored data.
  3. Runs the check again, then tries a badge entry as the test account and takes it back, so nothing is stored or sent (check 2 at the top of `20270106_activity_guard_tier_rank_grant.sql`). It must show no error: one row, "First Pour", or no row if that badge is already in the test account's feed.

  It can go before or after the notice limits (#614), read-mark (#817) and report alert (#617) migrations, or in the same sitting. The undo is at the end of the file.
  Why: a repeated entry or notice makes the friends feed look broken. It isn't urgent.
  Done 2026-12-28: you said "Yes, apply the double-entry migration" in chat, after hearing the #848 detail. The header check gave the expected value before and after. The badge entry as the test account went through the new function with no error (one row, "First Pour") and was taken back, so nothing was stored or sent. Two requests at the same moment were not tried on production; the tests cover that.
Added 2026-12-28 by the day shift (pull request #852, issue #648).

- [x] **Say "merge #852" in the day shift's chat or the Decisions chat** (2026-12-28, #852 at `d088441`). It is test tooling only: the stand-in server's hang, drop, error and short-token modes and three simulator flows. QA passed the final commit and the gate labelled it `gate:auto`; it is left for you only because it changes `mobile/CODEMAGIC_SETUP.md` and `scripts/sim-screenshots.sh`, which no session may merge. Nothing changes for users. Why: until it is on `main`, the next simulator batch can't run the three flows that take save-while-unreachable checks off your phone list. Done 2026-12-28: merged as `de9963c4` after Matt said "Yes" in the day shift's chat.
- [x] **Press Merge on pull request #861, or say "merge #861" in a chat** (2026-12-28, day shift, #860). It corrects five phrases in section 7 of `mobile/CODEMAGIC_SETUP.md` so the guide matches what the simulator runs showed; QA passed it and the gate labelled it `gate:auto`, but the file is outside `docs/`, so only you merge it. Nothing to apply or deploy. Why: until then the guide still says `relaunch-unreachable` has never passed on a simulator, which the next shift would read as true.
  Done 2026-12-28: merged as `28d0b65d` on Matt's "Yes" in the day shift's chat.
- [x] **Press Merge on pull request #864, or say "merge #864" in a chat** (2026-12-28, day shift, #648). It adds one simulator flow, `friend-not-found`, that signs in on the stand-in server, looks up an address nobody uses from Add a friend, and measures that the "No account found" reply sits above the keyboard and the tab bar (the #593 check). Test tooling only: nothing changes for people using the app, and nothing to apply or deploy. QA passed it and the gate labelled it `gate:auto`, but it changes `mobile/CODEMAGIC_SETUP.md` and a flow file, so only you merge it. Why: the simulator run that would take #593 off your phone list can be started from the branch, but its record and the next slices of #648 build on this being on `main`.
- [x] **Press Merge on pull request #867, or say "merge #867" in a chat** (2026-12-28, day shift, #648). The first real simulator run of `friend-not-found` failed because a fresh simulator covers the keyboard with iOS's slide-to-type introduction. #867 has the simulator script switch that introduction off before the app starts, has the flow dismiss it if it still shows, and names it when a run fails because of it. Test tooling only: nothing changes for people using the app, and nothing to apply or deploy. QA passed it and the gate labelled it `gate:auto`, but it changes `mobile/CODEMAGIC_SETUP.md` and a flow file, so only you merge it. Why: every later simulator flow that types needs this.
- [x] **Say "run the friend lookup flow again" in a chat** (2026-12-28, day shift, #648). The failed run (Codemagic 6b3308fb3bb6ddfaccf4b96e) used about 13 of the 25 build minutes a batch may use without asking. A second run takes about 13 to 14 more, so the batch would pass 25. It can run from #867's branch, before or after the merge. Why: until it passes, the #593 line (the "No account found" reply above the keyboard) stays a check on your phone.
- [x] **Say "merge #883" in a chat, or press Merge on GitHub** (2026-12-28, day shift, #648). Pull request #883 changes words in `mobile/CODEMAGIC_SETUP.md` only: the `friend-not-found` flow is marked as passed on the iOS 16.4 simulator, with the build that proved it. The approval gate labelled it `gate:auto` at `5b84d7b2`; it waits for you only because files outside `docs/` are yours to merge. Nothing to decide, apply or deploy. Can wait. Why: until it merges, the guide still says that check has not passed.
  Done 2026-12-28: merged on your "Yes." in the day shift's chat.
Added 2026-12-28 by the night shift (issue #817). One small migration; it needs no app build.

- [x] **OK the notice read-mark migration** (2026-12-28, #817), once its pull request has merged. Tell Claude in chat, "apply the notice read-mark migration", and stay in the chat while it runs, about 2 minutes. Claude runs the read-only check written at the top of `20270108_notification_read_mark.sql`, applies the file, and runs the check again. It changes no stored data, and the undo is at the end of the file.
  Do it before the notice limits migration (#614), or in the same sitting. Don't OK the limits one alone.
  Claude then marks a notice read as the test account, through the app's own request, and checks it stays read. Nothing for you to do on a phone; if you want to look anyway: with an unread notice, tap the bell, tap "Mark all read", reopen the app, and see it is still read (opening the bell alone marks nothing).
  Why: it belongs with the notice limits, which are wanted before release.
  Done 2026-12-28: you said "proceed with all your recommended steps" in chat; #820 merged and the migration was applied. After it: signed-out accounts can change nothing, signed-in accounts only the read mark. As the test account, marking a notice read worked and changing another field was refused.
- [x] **On the next TestFlight build: update over a blocked build** (2026-12-22, issue #454). Done 2026-12-28 on Matt's iPhone: build 129 was blocked (#876), build 130 was installed over it from TestFlight, and his wines and sign-in were still there ("It worked, wines and sign in still there"). The screen itself passed on 2026-12-26.
Added 2026-12-27 by the engineer (issue #794). Friends never see "earned a badge": the database refuses every one of these entries because one permission is missing. The fix is a one-line migration. It needs no app build.

- [x] **OK the badge feed migration** (2026-12-27, #794). Done 2026-12-27: Matt said "Proceed" in the day shift chat; applied as `20261228034302 activity_guard_tier_rank_grant`; the permission reads true and the test entry showed one row, "First Pour", rolled back. Tell Claude in chat, "apply the badge feed migration", and stay in the chat while it runs, about 2 minutes. Claude does the rest:
  1. Reads the permission before. It must say `false`:

     ```sql
     select has_function_privilege('authenticated', 'private.badge_tier_rank(text)', 'execute') as may_rank;
     ```

  2. Applies `20270106_activity_guard_tier_rank_grant.sql`, which runs only this:

     ```sql
     grant execute on function private.badge_tier_rank(text) to authenticated;
     ```

  3. Reads the permission again. It must say `true`.
  4. Tries a real badge entry as the test account and takes it back, so nothing is stored or sent. It must show one row, "First Pour":

     ```sql
     begin;
     select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true)
       from auth.users where email = 'testdecanti@gmail.com';
     set local role authenticated;
     insert into public.activity_events (user_id, event_type, payload)
       select auth.uid(), 'badge_unlock', jsonb_build_object('badge_id', badge_id, 'tier', 'bronze')
       from public.user_badge_tiers where user_id = auth.uid() and badge_id = 'first_pour'
       returning event_type, payload;
     rollback;
     ```

  Afterwards friends start getting badge notices they haven't been getting. To undo it: `revoke execute on function private.badge_tier_rank(text) from authenticated;`.
  Why: friends are how one user brings another, and today a friend's badge never shows in the feed.
- [x] **Done by Claude, 2026-12-27; nothing to paste.** [claude-roles #113](https://github.com/RiddellMatt/claude-roles/pull/113) merged, and the five launcher tasks (day shift, night shift, standup, Monday brief, Friday clean-up) were replaced with new ones in a new launcher chat. The old tasks are turned off, not deleted.
Added 2026-12-27 by the engineer (issue #614). You approved the limits on 2026-12-27. The database part is one migration, and it needs no app build.

- [x] **OK the notice limits migration** (2026-12-27, #614), once its pull request has merged. Tell Claude in chat, "apply the notice limits migration", and stay in the chat while it runs, about 2 minutes. Claude applies `20270107_notification_limits.sql`, then runs the two read-only checks written at the top of that file: 2 triggers, both on, and 3 functions the app can't call. It changes no stored data, and the undo is at the end of the file.
  Do the notice read-mark migration (#817, `20270108_notification_read_mark.sql`) first, or in the same sitting. Don't OK this one alone.
  Afterwards a repeat notice about the same thing within 24 hours isn't sent, including when someone only changes their reaction, and nobody can have more than 50 friend requests waiting.
  Why: App Review expects protection from unwanted contact, and until this runs only friend lookups are limited.
  Done 2026-12-28: you said "proceed with all your recommended steps" in chat; #815 merged and the migration was applied. Both triggers are on, the app can't call the three functions, and `dispatch-notification-push` version 30 is live. Not proven: a real push with a long or blocked name on a phone.
- [x] **Before the next TestFlight build: put the new Supabase key in Codemagic** (2026-12-27, step 2 of #747). About 3 minutes, at a computer. It works whether or not the step 1 pull request has merged.
  1. In Supabase, open the project, then Settings > API Keys, and copy the **publishable** key. It starts with `sb_publishable_`. Don't copy the secret key.
  2. In Codemagic, open the Decanti app, then Environment variables, group `decanti_env`. Replace the value of `VITE_SUPABASE_ANON_KEY` with that key. The name stays the same.
  3. If you build on your own computer, change the same line in `.env.local`.
  4. Tell Claude it's done. You OK'd one TestFlight build for then (chat, 2026-12-28), so say it in that chat: Claude runs the short simulator check and starts it.
  Why: Supabase is retiring the old key in early 2027, and an installed app keeps the key it was built with. The store build has to carry the new one. Nothing changes on phones that already have the app.
  **Done 2026-12-29:** the saved value matches the live Supabase publishable key, and TestFlight build 131 was made with it.
Added 2026-12-27 by the day shift (issue #619). The clean-up migration was applied on 2026-12-27: the 4 push tokens saved without an install secret are gone, and each phone saves its own again. What is left is one start of the app.

- [x] **Start the app once on your iPhone** (2026-12-27, #619). Swipe Decanti away in the app switcher, open it again signed in, with notifications allowed, and tell Claude. Claude checks for a protected token saved after you opened the app. The count of protected tokens goes up only if your phone's old row was one of those deleted; if your phone already had a protected token, that row is just updated. Only bringing it back from the background may not be enough. Why: only a real phone can prove a phone saves its token again, and it brings your notices back if your row was deleted.
  **Done 2026-12-29:** Matt started the app and the phone saved its token again.
- [x] **OK the clean-up migration** (2026-12-27, #619). Tell Claude in chat, "apply the push token clean-up", on any day but Friday: on a Friday a phone could get a second dinner notice. Claude counts the tokens, applies `20270104_push_tokens_without_install_secret.sql` and counts again. The deleted rows can't be restored, and a phone whose row is deleted gets no notices until its next start. Why: every saved token should be protected on release day. **Done 2026-12-27:** Matt said "apply 784 migration" in the day shift's chat; applied at 15:36 UTC as `push_tokens_without_install_secret`. Tokens without a secret: 4 before, 0 after; with a secret: 2, unchanged.
Added 2026-12-27 by the day shift (issue #621). You chose to stop keeping a copy of the sign-in log in our database and to clear what is there. Do these in order. The switch comes first: if the log is cleared while it's still on, new entries are written again.

- [x] **Switch off the database copy of the sign-in log** (2026-12-27, #621). Done 2026-12-27: Matt switched it off; a test sign-in at 04:46 UTC on 2026-12-28 (11:46pm Eastern on the 27th) wrote no entry. About 2 minutes.
  1. Open the [Supabase dashboard](https://supabase.com/dashboard/project/wqkllahjpusemdpznxfb) → Authentication → Audit Logs (under Configuration).
  2. Switch off "Write audit logs to the database", and save if it asks.
  3. Tell Claude in chat that it's off. Claude reads the database's time, signs in with the test account, checks that no entry was added since, and tells you when it signed in.
  Why: the entries carry email addresses and stay after an account is deleted. Only the dashboard has this switch.
- [x] **Then check that Supabase still shows sign-ins** (2026-12-27, #621). Done 2026-12-27: Matt sent a screenshot of the Auth Logs page showing the test sign-in. How long those logs are kept was not read. About 2 minutes, the same day as the switch, after Claude's test sign-in and before the clean-up.
  1. In the same dashboard, open Logs, set Log Type to Auth, and set Time Range to cover the time Claude gave for its test sign-in.
  2. Look for that sign-in (the test account, at that time). Tell Claude whether it's there, and how long the logs are kept if the page says. If it isn't there, don't go on to the clean-up.
  Why: these logs will be the only sign-in history left for looking into abuse, the clean-up can't be undone, and the security pages give a time only once you've seen it.
- [x] **Last, OK the clean-up migration** (2026-12-27, #621). Done 2026-12-27: Matt said "Yes, apply the sign-in log migration"; applied as `20261228045135 clear_sign_in_log`, 1,491 entries to 0. Was: once you've seen the test sign-in in Logs. Tell Claude in chat, "apply the sign-in log clean-up", and stay in the chat while it runs. Claude counts the entries, applies `20270105_clear_sign_in_log.sql` and counts again: it must be 0. The deleted entries can't be restored. Nobody is signed out. Why: a deleted account should leave as little behind as we can manage on release day.
- [x] **Approve the wording and merge #639** (2026-12-25, issue #616). Done 2026-12-26: Matt approved the question, the switch and the privacy policy text in chat ("Approve and merge 639"). Claude had Google's paid terms (effective 2026-03-23) read again the same day; they match.
- [x] **Approve one line of the description** (2026-12-26). Done 2026-12-26: Matt approved it in chat, and App Store Connect reads back "Decanti scores the wines against what you have already rated, with reasons why." The old line promised every wine a score. Nothing else in the listing changed.
- [x] **Add three secrets in Supabase** (2026-12-25, issue #615). Done 2026-12-26: Matt said in chat that all three are set. Claude can't read them, so whether Apple accepts them shows only in the iPhone check, under Apple sign-in and account deletion.
- [x] **Tell Claude the secrets are in** (2026-12-25, issue #615). Done 2026-12-26: `delete-account` version 11 is live from `main`, sign-in still required. Checked with a throwaway guest account: no session is refused, no confirmation is refused, and a confirmed delete removed it.
- [x] **Check Client IDs, generate a new secret, paste it and test it** (2026-12-26, issue #637). Done 2026-12-26: Client IDs are right, the new secret is saved, and Matt's test sign-in ended on "Your email is confirmed". The sign-in log shows the Apple login at 19:03 UTC.
Added 2026-12-26 by the night shift (issue #613). One database rule changes, so that a block covers badge levels too. No app build is needed.

- [x] **Apply the badge levels migration** (2026-12-26, #613, PR #772). Done 2026-12-27 with Matt's OK in chat ("I approve all of these."): `20270103_badge_levels_follow_blocks.sql` is live, and the read-only check gave 1 row, all true. Pages 2, 4 and 5 in `docs/security/` say so.
- [x] **Make a CellarTracker account, add tasting notes and export them** (2026-12-26, issue #231). Done 2026-12-26: Matt pasted a real export with 3 notes. The names, producers, dates, scores and types came in right. It showed that a count of comments was added to each note; that is fixed.
- [x] **Export a wine with accents** (2026-12-26, issue #231). Done 2026-12-26: a Serbian rosé showed that CellarTracker writes Cyrillic letters as codes, which the import now reads. Matt pasted the text, so the saved file itself was tested only as a copy, in both encodings it could use.
- [x] **Move the DNS to Cloudflare** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Done 2026-12-26: all 24 records were copied, and the public registry lists Cloudflare's nameservers. A test email to info@decantiwine.com arrived. The domain stays registered at GoDaddy.
- [x] **Save the `CLOUDFLARE_API_TOKEN` secret in this repo** (2026-12-24). Matt said in chat on 2026-12-26 that it's in. It works: the first deploy with it succeeded the same day (#736).
- [x] **Answer two questions on [issue #709](https://github.com/RiddellMatt/WineRankingApp/issues/709), or leave them and the recommended answers get built** (2026-12-26, Product's spec for #709 and #718, day shift).
  1. Words only, or should the app also check that the account is gone? Recommended: words only.
  2. May the words send an Apple or Google user to sign in again, knowing that makes a new, empty account if the old one is gone, and tell them to delete that one too? Recommended: yes. The other choice is "contact support", which puts the work on you.
  Why: account deletion is a screen store review checks, and the change is yours to merge either way.
  Done 2026-12-27: Matt chose both recommended answers in the day shift's chat ("709 your recommendations"); recorded on the issue.
- [x] **Turn on billing for the AI scans (Gemini) and run a real scan** (2026-12-12, issue #597). Done 2026-12-26: Matt turned billing on and ran two label scans, both answered on the first try (server log, 1:33pm and 1:34pm ET). Cap: $25 a month, prepaid. The project was confirmed the same day.
- [x] **Check that billing is on the right project** (2026-12-26, issue #597). Done 2026-12-26: Matt read in AI Studio that Decanti's key is in the project WineRankingApp, on Tier 1 (paid).
Release blocker: the import has never been tested with a real Vivino file. CellarTracker's is done.

- [x] **Attach the Vivino export when it arrives** (2026-12-26, issue #231). Matt rated 3 wines and started the export on 2026-12-26.
  1. Attach the zip to the chat without unzipping it. Never commit it or attach it to an issue: the repo is public.
  2. If nothing has come in a few days, ask through https://www.vivino.com/contact.
  Why: Vivino doesn't document its columns, so only a real file shows whether the import reads them.
  **Done 2026-12-29:** Matt sent the zip. The app's own import code reads it: 3 wines with the right ratings, and nothing added the second time.
- [x] **OK the migration `20261228_neutral_default_name.sql`** (2026-12-25, issue #610). Applied 2026-12-26 UTC after Matt approved it in the Decisions chat. Both functions match the file, and no existing profile changed.
- [x] **Let Claude deploy `dispatch-notification-push`** (2026-12-25, issue #610). Deployed 2026-12-26 UTC as version 22, after pull request #667 merged. A real call answered 200, and the log shows no errors.
- [x] **Change the profiles that still have the old default, once** (2026-12-25, issue #610). Done 2026-12-26 UTC, after Matt's yes in the Decisions chat: 4 profiles are now "Wine lover", and no other name changed.
Added 2026-12-26 by the night shift (issues #694 and #618). The database will read the push secret from Supabase Vault instead of keeping it in its own set-up. Allow about 15 minutes in one sitting for steps 2 to 4. Don't start near 3:30am or noon Eastern, or near five past any hour from Thursday 7pm to Saturday 7pm Eastern: a timed job runs then.

- [x] **1. Save a new secret in Vault** (2026-12-26, #694). On your computer, run `openssl rand -hex 32` and keep the result somewhere private until step 3. In the Supabase dashboard: Integrations > Vault > Add new secret, name exactly `push_dispatch_secret`, value the result. Never paste it into a chat. Nothing changes yet. Why: without it, no push is sent after step 2.
- [x] **2. Reply "apply the push secret migration", and stay in the chat** (2026-12-26, #694). Claude checks that the Vault secret exists, by name only, and compares the live push function with `main`. Then it deploys `dispatch-notification-push` with `verify_jwt` off, reads back that the setting is off, checks that a call without the secret gets the function's own refusal (`{"error":"Unauthorized"}`, not the gateway's), and only then applies `20270101_push_secret_from_vault.sql`. Why: this closes finding 8 of the security audit before the release.
- [x] **3. Right away, set the same value for the functions** (2026-12-26, #694). In the Supabase dashboard: Edge Functions > Secrets, change `PUSH_DISPATCH_SECRET` to the value from step 1, then reply "done". Why: pushes fail between steps 2 and 3 and are not sent again; the notice in the app stays. A minute or two is fine.
- [x] **4. OK one live test** (2026-12-26, #694). Claude sends one notice between the two test accounts and runs the scan photo clean-up once, and checks that both answer 200 and that the three timed jobs kept their times. If either answers 401, Claude deploys the function again first, because a running function may still hold the old value; if it still answers 401, the two values differ, and you set both again. Why: the tests can't show that the two values match.

Done 2026-12-26, with Matt in chat: #706 merged, `dispatch-notification-push` version 27 deployed with `verify_jwt` off, the migration applied and the matching function secret set. A notice from Freetester to Testuser was sent to an Android phone (200), the scan photo clean-up answered 200, and the three timed jobs kept their times. No notice was created while pushes were off.
- [x] **Apply the reaction rules migration** (2026-12-26, #692, PR #719). Done 2026-12-26 with Matt's OK in chat ("Apply and test"): `20270102_reaction_write_rules.sql` is live, and the read-only check gave 4 rows, all true.
- [x] **One live test between the two test accounts** (2026-12-26, #692). Done 2026-12-26: Freetester reacted, changed the reaction and removed it, on a wine and on a test badge. All 6 steps passed with exactly 4 notices, and everything the test added was removed.
Nothing to deploy or apply: the change is only in the app, and build 131 (2026-12-29) has it.

- [x] **Check it on your iPhone, on TestFlight build 131 or later** (2026-12-26, #646). You need a second account to send friend requests from. Use a test account on the phone, with notifications allowed. (1) Sign out, send that account a friend request from the other one: nothing should arrive. (2) Sign in again and send another: it should arrive, and the phone shouldn't ask about notifications again. (3) Turn on Airplane Mode, sign out, close the app, turn Airplane Mode off and send one more: nothing should arrive. (4) Sign in to a different account on the phone, and send a request to each account: only the one signed in now should arrive. (5) If you have an iPhone that still has the older build: sign out there, install the new build, open the app once on the welcome screen, then send that account a request: nothing should arrive. Tell Claude what you saw. Why: a shared, lent or sold phone must not go on showing someone's notifications, and only a real iPhone can prove it.
  **Done 2026-12-30:** steps 1 to 3 and the first half of 4 passed on build 131 (Matt), with the notices sent from the test account: signed in they arrived, after signing out (online and in Airplane Mode) and after switching to another account they didn't, and the phone didn't ask again. Not sent: one to the second account, which is Matt's own; that half of step 4 waits in `docs/team/native-checks/waiting/`. Step 5 (an iPhone still on an older build) wasn't tried: both testers are on 131.
- [x] **Attach decantiwine.com and www to the Cloudflare copy** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Done 2026-12-26: Cloudflare shows both active, and Claude opened the live pages in a browser, including the page that returns people to the app after sign-in. The sign-in address and the email DNS records are unchanged.
- [x] **Turn off Cloudflare Web Analytics for decantiwine.com** (2026-12-26, from the website move, #736). Done 2026-12-26: Matt disabled it, and Claude checked that the script is gone from the live pages, the sign-in one included.
- [x] **Close #511** (whites named by place labelled red). Done 2026-12-25 by the day shift: fixed on `main` by #544, re-read in the code; closed with the evidence on the issue. Your own menu-scan test stays on #537.
- [x] **#430, confirm the scheduled scan-photo clean-up ran.** Done 2026-12-25: four scheduled runs succeeded (12-22 to 12-25) and no scan photo older than 48 hours is left. Closed.
- [x] **OK the migration `20261229_free_cellar_edit_stored.sql`** (2026-12-25, #581). Done 2026-12-26, after Matt's approval in the night shift's chat: applied before #682 merged. The live function has the new clause and still stops at 20 wines.
- [x] **OK a live check on the free test account** (2026-12-25, #581, criterion 12). Done 2026-12-26 on `testdecanti+free@gmail.com`, inside a transaction that was rolled back: with 21 tried wines and no Pro, an edit saved, a new tried wine was refused ("Free cellar is full."), and a wishlist bottle could not be moved in. The account is as it was: free, no wines.
- [x] **OK the migration `20261231_milestone_reaction_notifications.sql`** (2026-12-25, #622). Done 2026-12-26, after Matt's approval in the night shift's chat: applied before #693 merged. One trigger calls the private function; nothing is left in `public`.
- [x] **OK a live check between the two test accounts** (2026-12-25, #622). Done 2026-12-26: Freetester reacted to a test badge event on Testuser, Testuser got exactly one notice, and the push function (version 23, with #691's wording) answered 200 and sent to Testuser's Android token. The reaction, both notices, the test event and the friendship were removed afterwards. Not seen: the push arriving on a phone.
- [x] **Run one real AI scan on a phone** (2026-12-25, issue #616), on the next TestFlight build. The question merged on 2026-12-26 (#639) and billing is on (#597).
  1. In the app, scan a menu, tap "Allow AI scan" and check that wines come back.
  **2026-12-29:** the scan went through to Google, but the app then failed on wines with no description (#932). The fix is live since that evening (`scan-menu` version 54, checked with a real scan), so scan the same menu again.
  Why: tests use a stand-in for Google, so this is the first real scan through the new question.
  **Done 2026-12-29:** Matt scanned the same menu on build 131 and the wines appeared. The server logged 40 wines in 5 seconds.
Matt, in chat, 2026-12-25: "I approve all of your recommended actions".

- [x] **Decide on an outside penetration test** (2026-12-24, issue #594 pull request). Answer: after launch.
- [x] **OK one simulator run for #570** (2026-12-24, night shift). Answer: wait until Jan 1, when the free Mac minutes reset. Recorded on #570.
- [x] **Rank #574** (2026-12-24, night shift). Ranked `p2` by Product.
Added 2026-12-25 by the day shift. The app change was merged on 2026-12-26 UTC (#649). The three secrets are in and the server function is live since 2026-12-26 (version 11). The check below was done on 2026-12-30 UTC; what it left out waits in `docs/team/native-checks/waiting/`.

- [x] **Ask for an iPhone build** (2026-12-25, issue #615). Done: TestFlight build 131 (2026-12-29) has it.
- [x] **Check it once on your iPhone, before the App Store submission** (2026-12-25, issue #615). Use a throwaway account made with Continue with Apple, never your own:
  1. More → Edit profile → Delete account, type DELETE, tap Delete account. Apple's sheet opens. Close it: nothing is deleted.
  2. Tap Try again and confirm. The welcome screen opens and says nothing about Apple.
  3. iPhone Settings → your name → Sign in with Apple: Decanti is no longer listed.
  4. Continue with Apple again: it offers to share your name and email, as the first time.
  Why: every test so far used a stand-in for Apple; only a phone shows that Apple really removes it.
  **Done 2026-12-30:** Matt was given these steps and said the deletion worked, on build 131. The server answered 200 with no Apple warning, the account is gone, and Continue with Apple made a new one. Matt named nothing that differed, but didn't confirm three parts one by one: closing Apple's sheet (step 1), Decanti gone from the Settings list (step 3) and Apple asking to share the name again (step 4). Those stay in the `615` files in `docs/team/native-checks/waiting/`.
- [x] **OK the first migration, `20261226_friend_profiles_and_lookup_limit.sql`** (2026-12-24, PR #607). Matt gave the OK in the launcher's chat on 2026-12-25. Applied the same morning and checked through the live API as the Pro test account: lookup returns only id, name and photo; the 21st try in a day answers 429; signed-out and direct calls are refused. PR #607 merged (`3de297a`) and `find-friend` deployed, version 1, with real calls and a clean log.
- [x] **Decide the 13 privacy mismatches** (2026-12-24, issue #594 pull request) You said to draft fixes for all 13 in chat on 2026-12-25 and approved the wording by merging the pull request for #642. The Gemini one stays with #616 and #597. When you fill in App Privacy, use the corrected answers ([Privacy manifest](#privacy-manifest)).
- [x] **Approve or change the proposed ranking of the 17 issues the night shift filed.** Done 2026-12-25: Matt approved it in chat ("go ahead with the 17 as proposed"). They are labelled, and Product ranked the other 23 issues that had no priority ([the shift log](https://github.com/RiddellMatt/WineRankingApp/issues/457#issuecomment-8066607107)).
- [x] **Paste one line into the "Decanti shift launcher (Haiku)" chat** (2026-12-25, Decisions chat). You approved the wording there, but the app only lets the chat the tasks belong to change them.
  1. Open the "Decanti shift launcher (Haiku)" session in the Claude app.
  2. Paste: `Make the two edits in this comment to both scheduled tasks, Decanti day shift and Decanti night shift, and change nothing else: https://github.com/RiddellMatt/claude-roles/issues/52#issuecomment-8070131332. I approve this change.`
  3. If it is refused there too, open https://claude.ai/code/routines and make the same two edits in each task.
  4. Tell the Decisions chat. It reads both tasks back and removes the "Never merge" line from claude-roles #52.
  Why: until then shifts can't merge their own to-do and docs updates, so those keep waiting for you.
  Done 2026-12-26: the edit was refused from other chats, so both tasks were remade with the two approved edits and the old ones turned off (Matt, in chat: "remake it if needed").
- [x] **OK the migration `20261230_wine_photo_urls_own_storage.sql`** (2026-12-25, #608). Done 2026-12-26, after Matt's approval in the night shift's chat: 0 of 54 wines failed the rule before, the rule is on and validated, and 54 wines remain. Checked on a Testuser wine inside a transaction that was rolled back: an outside address and an empty entry were refused, an address in our own storage was accepted. Not done: adding a photo through the app itself.
- [x] **On the first TestFlight build that has the Capacitor update, open the app and sign in** (2026-12-24, issue #592). The update changes the native layer every screen runs on, and a browser can't show that.
  1. Open the build from TestFlight. It should reach the welcome screen or your cellar as fast as before.
  2. Sign out, then sign in the way you normally do. Your wines and their photos should load.
  3. Tap "Find a bottle" on a wine, then "Privacy policy" in Settings. Both should open and close as before.
  Why: if the update broke sign-in or launch, every iPhone user would hit it.
  **Done 2026-12-29:** launch, sign-out and sign-in, "Find a bottle" and the privacy policy all worked on build 131 (Matt).
- [x] **Decide #559, #553 and the price label** (2026-12-24, "Start here"). Matt said yes in chat to all three: both pull requests merged, and the yearly label becomes $59.99 (#439).
- [x] **Decide how the menu scan shows an unknown wine and a tie** (2026-12-24, issue #537, left open when PR #553 merged). Matt said yes to both in chat on 2026-12-24: a wine Decanti knows nothing about says "Not enough to score this one" instead of "50% match", and "Top pick" shows only when one wine leads. Built in #565.
Added 2026-12-24 by the night shift, order changed the same night. Two database changes (migrations) with one server function between them. The first migration is applied and the `find-friend` function is deployed (2026-12-25). Claude applies the second after your OK in chat.

- [x] **Check friends on build 131** (2026-12-24, PR #607; build 131 of 2026-12-29 has the change). Signed in: open Social, check the feed and your friends show names and photos, open a friend's cellar, and send and cancel one friend request (the address you typed shows under the name). Why: the second migration must wait for this build.
- [x] **OK the second migration, `20261227_profiles_owner_only.sql`, once every tester has that build** (2026-12-24, PR #607). In App Store Connect, TestFlight, check that nobody still uses an older build (expire the older ones if unsure), and the same for any Android testers. Then reply "apply the second friends migration". Claude applies it and checks it with both test accounts; open Social once more afterwards. Someone on an older build would see friends without names and an empty friend feed, and couldn't add anyone by email, until they update; their own cellar, scans and purchases keep working. Why: this is the step that makes profiles private to their owner and the lookup limit complete, so it should be in before the public release.
  **Done 2026-12-29:** friends checked on build 131, then the second migration applied on Matt's OK (2026-12-30 03:44 UTC). A signed-in test account reads only its own profile row, and Matt saw friends' names and photos in Social afterwards.
Added 2026-12-24 by the day shift (10:10am ET; log on #457).

- [x] **Say whether a failed name load should get its own message.** After a failed profile read while online, Edit profile fades the name field and says nothing. The UX tester suggests "Couldn't load your name." with Try again. That is new wording, so it waits for you; it would be a small follow-up pull request. Answered by Matt in chat, 2026-12-25: yes, with that wording (#643).
- [x] (merged 2026-12-24 on your word) **Decide PR #577 (#557, `gate:board`).** A grape counts only for its own type on saved wines too, so a saved wine's likely score can change after the update with no notice. Recommended: yes. Why: the menu card and the saved wine disagreed for the same bottle.
- [x] (merged 2026-12-24 on your word) **Look at PR #578 (#542 part A).** A full free cellar with an unsent change still shows a wine at large text. It restyles the free-limit banner on short screens, which is why it comes to you. Read the gate comment on the pull request for its label and reason.
Ticked 2026-12-24 by the day shift (10:10am ET): Matt merged both pull requests.

- [x] **Decide PR #585.** Merged by Matt 2026-12-24. A paying member whose purchase the server has missed no longer loses a 21st wine added offline: it stays on the phone with the unsent line and is sent once the purchase is linked. Read the gate's comment on the pull request for its label and the choices you'd be accepting; QA's one list of them is in its round 3 report there. Why: today the wine, its notes and its photo are thrown away after the app has already given points for it.
- [x] **Decide PR #587, after #585.** Merged by Matt 2026-12-24. When the store is slow or silent at launch, Profile, the quiz card and the ranking question stop waiting after 5 seconds. The limit never changes anyone's plan. It also stops a guest's "Guest" being saved over a real account's name. It is built on #585, so merge that one first. Read the gate's comment on the pull request for its label and what you'd be accepting. Why: on weak signal Profile sat on "Loading profile…" and Edit profile could save the email's first part over a real name.
Added 2026-12-24 by the day shift (10:10pm ET; log on #457).

- [x] **Decide PR #601.** Merged by Matt 2026-12-24. A paying member whose purchase the server has missed no longer sees "No free AI scans left" and an offer of Pro when a menu or shelf scan is refused. The card says your wording A, "Pro isn't linked yet", with Try again, and Use basic scan for a menu. Read "What this makes worse than today" in the pull request: someone whose Pro really has ended, but whose app still shows Pro, sees the same card. Why: today the app tells someone who has paid to pay.
- [x] **Paste one line into the "Decanti shift launcher" chat** (2026-12-24, your chat about answering on pull requests). Only that chat can change the two scheduled tasks' instructions.
  1. Open the "Decanti shift launcher" session in the Claude app.
  2. Paste: `Update your two scheduled tasks, Decanti day shift and Decanti night shift, with the wording in this comment: https://github.com/RiddellMatt/claude-roles/issues/52#issuecomment-8050809015. Keep the schedules. I approve this change.`
  Why: until then a new comment from you doesn't make the hourly launcher start a shift, and the tasks still tell shifts not to deploy functions. Shifts that do start already look for your comments, from claude-roles #52.
  Done 2026-12-24: the two scheduled tasks (now "Decanti day shift (Haiku launcher)" and "Decanti night shift (Haiku launcher)") carry the new wording; read from the task list by the night shift.
- [x] **Invite 5 to 10 wine drinkers who know each other to the TestFlight build** (2026-12-23, strategy session; checkpoints in #539).
  1. Pick one group: friends, a tasting group or a wine club. People who know each other matter more than the number.
  2. Add them as testers in App Store Connect (TestFlight → External Testing, or Internal if they're on your team) and send the invite link.
  3. Ask them to log the wines they drink and add each other as friends. Don't remind them after the first week.
  4. Tell Claude the date they started. Claude reads from PostHog who is still logging and adding friends in week three.
  Why: it is free, and it is the only test of the friends and ranking pitch before release. A small group can show that it fails; it can't prove that it works.
  **Skipped 2026-12-30:** Matt decided against it. Matt and one other steady tester carry on; others would not test as consistently. So the friends and ranking pitch first meets a real group after release.
- [x] **Answer the launch plan** (2026-12-23, issue #547). Matt answered in chat on 2026-12-24: move the release date if the Apple organisation account isn't ready on 2027-01-15, and release iPhone without waiting for Android.
- [x] **Choose the store image order and how they get uploaded** (2026-12-23, issue #514). Matt left it to the Growth agent on 2026-12-24: cellar, menu scan, wine, passport, friends, dragged into App Store Connect by hand. Nothing is uploaded yet.
- [x] **Decide three things about the store screenshots** (2026-12-23, issue #514). Matt answered in chat on 2026-12-23: direction B, Terracotta Label; the fifth caption is "Your wine passport, stamped as you taste.", the other four stay; the iPhone shots go without the tab bar, on Claude's recommendation, with no fake bar and no simulator run. The set is built from those answers (`docs/store/SCREENSHOTS.md`).
- [x] **Tell Claude which privacy messages are published in AdMob** (2026-12-23, issue #558). About 5 minutes, on a phone or computer.
  1. Open https://admob.google.com and choose **Privacy & messaging**.
  2. Look at **European regulations** and at **US states**. For each, note whether a message is published, and for which Decanti app (iPhone, Android).
  3. Open **Apps** → Decanti (iPhone, then Android) → **Ad units** → the banner, and note whether **Automatic refresh** is on. Don't change it.
  4. Send Claude both answers, or screenshots. Don't publish anything new yet: the build with #558 should be out first.
  Why: if a European message is live, the shipped app is missing the link Google requires for changing or withdrawing consent. If none is live, European users get no consent form and the new row never shows. Refresh decides whether Google keeps requesting ads by itself while a banner is up, which matters when someone's refusal arrives late.
  **Done 2026-12-29:** a European message is published for the iPhone and Android apps, now with "Do not consent" beside "Consent". No US states message. Banner automatic refresh is "Google optimized". What follows from this is in "Ads before launch".
- [x] **Set up Google Search Console for decantiwine.com** (2026-12-23, issue #547; click-by-click directions are in [#598](https://github.com/RiddellMatt/WineRankingApp/issues/598), as you asked on 2026-12-24). Free, about 10 minutes, before release.
  1. Go to https://search.google.com/search-console and add a property of type **Domain**: `decantiwine.com`.
  2. Google shows a TXT record. Add it in Cloudflare, which hosts this domain's DNS since 2026-12-26 (decantiwine.com, DNS, add a record of type TXT, name `@`), then press Verify.
  3. Tell Claude when it's verified, or comment on #598.
  Why: the website has no traffic measurement, and Search Console only collects data from the day it's set up.

  Done 2026-12-26: Matt verified the property, and Claude saw Google's TXT record in the public DNS, with the email records still in place. The sitemap (`https://decantiwine.com/sitemap.xml`) loads; whether it was submitted in Search Console isn't confirmed.
- [x] **Scan three or four real menus on the next TestFlight build, including one that lists whites by place** (2026-12-23, issue #537). After the deploy above:
  1. Look at whites with no grape named (Sancerre, Chablis, a white Burgundy): the taste line should never say "Typical Red wines".
  2. Save one of them and check its type. If the app can't tell, it opens the save form and asks.
  3. Send Claude the photos and any wine with the wrong type.
  Why: this was tested on text from real lists and made-up AI answers, never on a photo through the live AI scan.
  **Done 2026-12-30:** Matt photographed a page of 24 white Burgundies, none with a grape named, and scanned it on build 131: all 24 were read and all said a typical white. Claude then sent two sections of the same page without the "French White" title through the live scan: 19 of 19 came back White, and build 131's own code labels and saves them as White. With the AI's grape and type taken out, 18 still come out White and the Beaune (red or white by name) asks. Saving one on the phone (step 2) wasn't tried: it is now a step under #404, with more real menus.
- [x] **Merge the shared-link pages, then OK the function deploy, in that order** (2026-12-23, issue #516). Done 2026-12-23 on Matt's word in chat: PR #549 merged, `top.html` and `share.html` went live, then Claude deployed `top-list` (version 2) and `wine-share` (version 7) with the sign-in check off. Checked live: a stored share's link opens the page with the wine, score and card image, and its data holds no account id. Not checked: a found top-10 list (none exists yet) and a phone.
- [x] **Look for old image links outside the repo** (2026-12-23, issue #515; the website pull request merged the same day, so the old files are now gone). Claude has no connection that shows these.
  1. Supabase → Authentication → Emails: open each template's source and look for `favicon`, `/brand/` or `/icons/`. Done 2026-12-29 for "Confirm sign up" and "Reset password": none. The other templates are left.
  2. App Store Connect and Play Console: look for the same in the listing text.
  3. Tell Claude about any you find. None is the expected answer.
  Why: the pull request deletes old logo files from decantiwine.com, and an email still pointing at one would show a broken image.
  **Done 2026-12-30:** all six email templates checked (Matt's screenshots): the last four are plain text with no images. The store listing text cannot show images, and Google Play has no public listing yet (its store address answers "not found").
- [x] **Find an iPhone on iOS 15** (2026-12-23, closed 2026-12-25, issue #519). Not needed any more: you couldn't get one, and chose a newer minimum instead: iOS 16 on 2026-12-25, then iOS 16.4 on 2026-12-26, because older versions ignore some of the app's layout rules (#704).
- [x] **Say OK in chat to deploy the `scan-menu` function** (2026-12-23, issue #537). Done 2026-12-23 on Matt's OK in chat: Claude deployed version 47 from `main`. Three scans on the test account, from rendered pages of real lists: a contents page gave 0 wines; a page of about 84 reds gave 86 wines, all Red, in 10.8 seconds; a mixed page gave 20 wines, all typed (one Malvasia among the reds came back Red). Not checked: camera photos or a phone, which the TestFlight item under To do covers.
- [x] **Turn on Enforce HTTPS for decantiwine.com** (2026-12-23, found by QA on PR #549). Matt turned it on 2026-12-24. Checked: http://decantiwine.com and http://decantiwine.com/share.html answer 301 to https.
- [x] **Approve the featuring nomination and the description fix** (2026-12-22, issue #455). Matt approved the exact before → after in chat. Claude sent both in one `asc-ops` run on 2026-12-22: the description no longer names other apps, and the nomination is `SUBMITTED` (id `449e5031-2fe6-45dd-b40c-98178f1e30af`, App Launch, 2027-01-26 to 01-31, United States, iPhone). If the release date moves, ask Claude to update the nomination's dates; that needs a new approval.
- [x] **Ask Codemagic support why builds aren't starting** (2026-12-22, art audit #479). No longer needed: three `asc-ops` builds sat in the queue unstarted on 2026-12-22 (19:13, 20:16 and 22:20 UTC; Claude cancelled each, none used build time), but builds were starting within seconds again by 01:50 UTC on 2026-12-23, with nothing changed on our side. The cause was never found. If it happens again, ask Codemagic's chat with the stuck build ids.
- [x] **Decide on Apple's artwork licence** (2026-12-22, issue #482, PR #489). Matt accepted the "Developer Artwork License Agreement for Sign in with Apple" (EA1677) for the company in chat on 2026-12-22, and chose that the build fetches the logo, so this repo stays public and the files never enter it. Built in PR #489: `scripts/fetch-apple-sign-in-logo.mjs`. If Apple changes the download, the build stops, and Matt accepts any new licence before the hash is updated.
- [x] **No TestFlight or Play build until #462 is merged** (2026-12-22, from PR #461). Done: PR #471 merged on 2026-12-22 (`98413b5`), so this no longer holds builds back (the native checks queue still does). As merged: paid Pro lasts 7 days from the first app open that couldn't confirm the plan (your choice); buying, restoring or a promo code clears that clock; a profile load with no answer after 10 seconds counts as unconfirmed; a clock reset before every open is stopped at 140 unconfirmed opens. Tell Claude if you want any of the last three changed: `saveUnlockedPro` and the constants at the top of `src/pro.ts`.
- [x] **Read and approve the App Store listing draft** (2026-12-22, issue #421, Growth trial run 1). Matt approved the exact before → after in chat. Claude sent it in one `asc-ops` run and read it back: name "Decanti: Wine Journal & Cellar", subtitle "Menu scanner & bottle ratings", keywords, promotional text, description (with the yearly price as $59.99, which is what the store charges), Food & Drink and Lifestyle, support and marketing links to decantiwine.com, and the privacy link moved to decantiwine.com. Nothing was submitted for review. Follow-ups: #439 (the app's "$60" label), #440 (support page and site copy).
- [x] **Read the second licence inside Apple's logo download, and say it's fine** (2026-12-22, PR #489). Matt accepted the "Apple Design Resources License" file in chat on 2026-12-23, together with the merge of #489 and the fact that every app build now depends on Apple's download matching the recorded hash. If Apple changes that file, app builds stop until someone checks the new file and its licence and updates the hash.
- [x] **Delete `tmp-resave-avatars` in Supabase** (2026-12-22, issue #411). Dashboard > Edge Functions > `tmp-resave-avatars` > Delete. Why it matters: only tidiness. It was a one-off that re-saved two profile photos, and it now does nothing (needs a sign-in, then answers 410). Claude can't delete functions through the connector.
  **Done 2026-12-29:** Matt deleted it; the live function list no longer has it.
- [x] **Decide: does an offline "Use basic scan" use up a free AI scan?** (2026-12-21, issue #334, PR #391) Decided 2026-12-21: no. Matt approved it as built in chat, along with the `scan_fallback_basic` analytics event (its only property is `kind`).
- [x] **On the next TestFlight build, make one new account right after signing out** (2026-12-21, updated 2026-12-26, #393). About 2 minutes; no purchase needed.
  1. In Decanti, go to More > Sign out. Don't close the app.
  2. Create an account by email with a new `testdecanti+<suffix>@gmail.com` address, such as `testdecanti+tf2@gmail.com`. It's tagged as a test user by itself, so it doesn't count toward the 500.
  3. Tell Claude the address. It checks that `signed_up` arrived with `app_env = release`.
  Why: on 2026-12-26 a sign-up made right after a sign-out had no release label and didn't count toward the 500-user target. #750 fixes it and needs one look on a phone.
  **Done 2026-12-29:** a sign-up right after a sign-out on build 131 arrived as `signed_up` with `app_env = release`.

**The trial purchase no longer blocks the release** (Matt, 2026-12-26). It is an accepted risk: Claude checks the first real trial instead, which may be Apple's reviewer (`trial_started` in PostHog, a row in `pro_trials`, and the webhook's log).
- Seen on TestFlight, 2026-12-26: `user_intent_set`, `paywall_viewed`, `checkout_started` with `trial = true`, and the 14-day trial on the button. A yearly Sandbox purchase without a trial reached the live webhook the same day and got 200.
- Tested without a phone: the real `revenuecat-webhook` code for a trial starting, being cancelled, converting and ending (`scripts/revenuecat-webhook.test.ts`). The live database accepted the same writes for a test account, then they were undone.
- Never seen: Apple and RevenueCat sending a real trial.

If a Mac is ever at hand, the full test is: connect the iPhone to a Mac with Xcode once, so Settings > Privacy & Security shows Developer Mode, and turn it on. Sign out under Settings > your name > Media & Purchases (TestFlight uses that login until you do). Sign in with the Sandbox tester under Settings > Developer > Sandbox Apple Account, buy Yearly, then sign back in under Media & Purchases. Typing the tester's login into the purchase pop-up instead failed with "iTunes account creation not allowed".
- [x] **OK and apply the `signed_up` claim migration** (2026-12-21, issue #396, PR #398). Matt approved it in chat. Claude applied `20261224_signup_event_claim.sql` to production through the Supabase connector and checked it: 0 of 19 profiles without the flag, `claim_signup_event` is security definer, anon can't run it, authenticated can, and the profile guard locks the column. It was applied before any build that includes the PR, as the order required.
- [x] **Say OK to put the upload fixes live** (2026-12-21, issue #407, PR #408). Done by Claude on 2026-12-22 with your OK in chat. `share-cards` takes only PNGs up to 5 MB (an HTML upload got 415, a real card and its share page work). `scan-label` v47 and `scan-menu` v46 match `main`; live scans worked, and the photo was deleted after a scan and after a refused one. `clean-scan-uploads` answers 401 without the secret and is scheduled daily at 08:30 UTC. A first run by hand deleted the 7 scan photos over 24 hours old; the other 29 go in the scheduled run once they pass that age. The 2 profile photos stored before the fix were re-saved without camera metadata the same day (#411); neither had a location in it.
- [x] **Add the Lowcountry roles plugin to your claude.ai account** (2026-12-20, claude-roles #16 and its pull request). Cloud sessions ignore the marketplace that `.claude/settings.json` declares: adding it needs the workspace trust dialog, which cloud sessions never show. So the `lowcountry` roles have never loaded in a cloud session, and every session falls back to running the role files by hand. Done 2026-12-21: a new WineRankingApp session listed the `lowcountry:*` agents and skills as plugin agents (synced from claude.ai), and `company-context` printed no setup warnings.
- [x] **Apply `20261223_register_my_device_conflict.sql` to production** (2026-12-20, issue #375, PR #378) Done by Claude on 2026-12-20 with your OK, after a rolled-back test as the test account. Applied as `20261220141804 register_my_device_conflict`: the live function uses `on conflict on constraint profile_devices_pkey`, still takes `device_id text`, is security definer and callable by `authenticated` only. Signed in as the test account at 375×667 and 430×932, Red and White, `register_my_device` returned 204 each time (was 400); the account now has device rows and a `signup_device_id`; no "ambiguous" errors in the Postgres logs since the apply. You accepted the shared-phone rule for launch: a friend who signs up on a phone an existing user has used fails the referral device check.
- [x] **Merge PR #378** (2026-12-20, issue #375) Merged by Claude on 2026-12-20 at your request in chat; `main` now has the migration and regression test that match production.
- [x] **Check profile saves in the app** (2026-12-20, issue #363). Claude applied `20261220_profiles_update_no_recursion.sql` on 2026-12-20 with your OK and checked it on production: the policy reads `(( SELECT auth.uid() AS uid) = id)`, `reset_profile` no longer touches it, and rolled-back saves as the test account worked (name saved; `created_at`, `email`, `is_pro`, `referral_code` and progress unchanged after an attempt to change them; another user's row untouched).
  1. In the app, signed in as the test account: change the display name, a push setting and the ranking choice, close and reopen the app, and confirm they stuck.
  2. A day later, in Sentry, search for `42P17` or "infinite recursion detected in policy for relation profiles": there should be no new errors from `profiles` after 2026-12-20 13:00 UTC.
  Why: until now every profile save failed for every user; this confirms the fix from the app's side.
  **Done 2026-12-30** (build 131, iPhone): the ranking choice and a notification switch changed in the app and are saved on the server, with the display name, and stayed after a restart (Matt). No such error since the fix: none in PostHog, where the app sends its errors (it has no Sentry code, so step 2 named the wrong place), and none in the last day of database logs.
- [x] **Stripe cleanup: apply the migration and redeploy revenuecat-webhook** (2026-12-20, issue #367, PR #368) Done by Claude on 2026-12-20 with your OK: `20261221_drop_stripe_leftovers.sql` applied (no `stripe` columns or indexes left; `pro_trials` accepts `app_store`, `play_store`, `other`), and `revenuecat-webhook` deployed as v33 from `main` (JWT check still off; it answers 405 to GET and 401 to a POST without the secret).
- [x] **Check that merging to `main` doesn't start a Codemagic build** (2026-12-19, spend guard PR) You saw no new builds on the dashboard after merging #333, and Claude's check of the build list a minute after the merge saw none either.
- [x] **Move promo codes into the capped table, then deploy redeem-pro** (2026-12-19, promo code cap PR). Steps 1 to 3 are done; step 4 is yours.
  1. ~~Apply migration `20261220_promo_code_caps.sql`~~ Done 2026-12-19: Claude applied it with your OK. The tables are empty, and signed-in users can't read them.
  2. ~~Add the current codes~~ Done 2026-12-19: a one-off function copied the 1 code in `PRO_UNLOCK_CODES` server-side with a cap of 50 and no expiry, so it was never shown in chat. To add more later: `insert into promo_codes (code, max_redemptions, expires_at, note) values ('FRIENDS2027', 50, '2027-03-31', 'friends and family');` (null = no cap or no expiry; stored upper case). To switch one off: `update promo_codes set active = false where code = '...';`
  3. ~~Deploy `redeem-pro`~~ Done 2026-12-19 (version 31, with your OK). A request without a session gets the function's own "Invalid session" error. Tried signed in the same day, from the free test account: five wrong codes each returned "That code is not valid.", the sixth "Too many tries. Try again tomorrow." The real code wasn't tried; `redeemed_count` is still 0 of 50.
  4. Once it's live, in Supabase → Edge Functions: delete the `PRO_UNLOCK_CODES` secret, and delete the retired `import-promo-codes` function (it only returns 410 now).
  Why: any current code unlocks Pro for unlimited accounts, so one public post gives Pro away for good.
  **Done 2026-12-29:** Matt deleted the secret and the function. The live function list no longer has `import-promo-codes`; the secret's deletion is on Matt's word.
- [x] **Start sessions that touch Codemagic or App Store Connect in the "WineRankingApp" environment** (2026-12-19, follow-up session) Confirmed 2026-12-19: this session ran there. Codemagic answered, `DECANTI_TEST_PASSWORD` was set, and the iOS simulator check, the asc-ops role probe and the test-account sign-in all ran (push-trigger removal PR).
- [x] **Turn on Codemagic billing for Android emulator checks** (2026-12-19, issue #336) You turned it on (pay-as-you-go; Linux $0.045 a minute, 250 free Mac minutes a month stay). Claude hasn't yet re-run the Android check.
- [x] **Confirm whether merging to `main` starts a Codemagic build** (2026-12-18, agent system setup, PR #320) Confirmed it doesn't, on 2026-12-19, from GitHub. Codemagic posts a check to the commit for every build it runs: the manual simulator and emulator runs on #351 and #333 show up. None of the 15 merges from #320 to #355 has an `ios-testflight` or `android-play-internal` check. The `triggering` blocks are still in `codemagic.yaml`, so a push webhook added in Codemagic later would start builds. Removed on 2026-12-19 (push-trigger removal PR), so a webhook can't start them either; builds start only through `native_checks.py`.
- [x] **Check a failed menu scan on your phone** (2026-12-18, issue #325, failed-scan card PR)
  1. On a TestFlight build with this change, turn on Airplane Mode, open Add → Scan a menu and take a photo. You should see "You're offline" with Try another photo and Try again.
  2. Turn Airplane Mode off, tap Try again: the same photo should scan.
  3. On a free account, photograph something with no wine list (a blank wall). You should see "Couldn't spot any wines", "This didn't use up a free scan", and the free-scan count shouldn't drop.
  **So far (2026-12-30, build 131, iPhone):** steps 1 and 2 done: Matt went through them, and the retry reached the server and read 24 wines. Step 3 done the same day on a free account: "Couldn't spot any wines", "This didn't use up a free scan", and 5 scans still left.
  Why: Claude rendered the offline and no-wines cards in a browser, but couldn't run the signed-in AI scan or the real camera here, and this is the moment a first-time guest decides whether to keep the app.

Grouped by where you do it. Re-checked 2026-12-12: Claude confirmed what it can see (Supabase, PostHog, Codemagic, GitHub) and left the rest for you.
- [x] **Ship the 20-wine build and check the store text** (2026-12-15, free cellar 20 PR #310)
  1. ~~Apply `20261219_free_cellar_cap_20.sql` to production.~~ Done 2026-12-15: Claude applied it and confirmed the database cap is 20.
  2. ~~Ship the next TestFlight build so the app shows "x/20 free".~~ Done: the build started 2026-12-22 (`3e714a34`) includes #310.
  3. App Store Connect → Decanti → the version's screenshots: change any "8 wines" to 20. The description and promotional text are fine (Claude read them on 2026-12-26: they say 20).
  Why: builds already out still say 8 free wines, and the store page should match what the app offers.
  **Done 2026-12-30:** Matt looked: version 1.0 has no screenshots in App Store Connect yet, so none can say 8. The finished set goes in with the release build (#514).
- [x] **Apply the share-links migration** (2026-12-13, security audit). Claude applied `20261127_organic_shares.sql` on 2026-12-12; the `wine_shares` table and `share-cards` bucket now exist. Worth one check: share a wine and open the link in a private browser window.
- [x] **Check `POSTHOG_KEY` is set for edge functions** (2026-12-12, launch checks PR) You confirmed it on 2026-12-12. The first server error or trial event will show it working in PostHog.
- [x] **Limit guest sign-ups per IP** (2026-12-12, launch checks PR) You set "Rate limit for anonymous users" to 10 on 2026-12-12.
- [x] **Make password-reset emails reach users** (2026-12-12, to-do review) Custom SMTP through Resend is on: the auth logs show the email limit going from 2 to 30 an hour at 21:30 UTC. Reset template and OTP length done by you. The first real send is in the iPhone checks.
- [x] **Read the two new PostHog alerts** (2026-12-12, launch checks PR) Confirmed 2026-12-12: "Error spike: more than 3 errors in an hour" and "Edge function failed" are enabled, checked hourly, email you, and neither is firing.
- [x] **Run the release, security audit and Pro code migrations, and deploy the edge functions** (2026-12-12) Claude applied the migrations and deployed all functions from `main`; `dispatch-notification-push` is version 20 and accepted a test call with the webhook secret.
- [x] **Turn on anonymous sign-ins** (2026-12-12, to-do review) Turned on 2026-12-12; Claude reviewed the RLS policies (guests only see their own data). The Supabase advisor now lists "Anonymous Access Policies" warnings for each table: expected, covered by that review.
- [x] **Apply the badge goals and Platinum migration** (2026-12-11, PR #272)
  `badge_goals_per_badge` is applied to production: `user_badge_tiers.tier_rank` exists, and the new goals and trigger are live.
- [x] **Apply the scan reservation migration, then deploy `scan-menu` and `scan-label`** (2026-12-11, scan quota PR) `scan_usage_reservations` is applied (both usage tables have `counted`), and both functions were redeployed after it merged.
- [x] **Apply the wine comparisons migration** (2026-12-11, PR #276)
  `wine_compared_with_ids` is applied to production: `wines.compared_with_ids` exists with its 20-item limit, so builds from `main` can save wines.
- [x] **Fix Codemagic's push trigger** (2026-12-11) Not wanted: you'd rather ask Claude to start builds, which it does through the Codemagic API.
- [x] **Merge the iOS simulator screenshots workflow** (2026-12-11, PR #287) Merged 2026-12-12; `ios-sim-screens` is manual only and Claude asks before every run.
- [x] **Put a hard limit on Gemini usage** (2026-12-11, reel review) Checked 2026-12-12: Decanti's only Gemini key (ending removed) is in an AI Studio project (ID removed; it is also named "WineRankingApp", but not the Cloud project `winerankingapp`), on the Free tier with no billing. Google can't charge for it, and the free limits already stop requests. If billing is ever set up on it, set the per-day quota or a spend limit then (AI Studio, Usage & Billing).
- [x] **Redeploy `dispatch-notification-push` with the Platinum label** (2026-12-11, PR #272)
  Version 19 is live.
- [x] **Save the test account's password as an environment variable** (2026-12-11, test account) Confirmed 2026-12-19: Claude signed in as testdecanti@gmail.com with `DECANTI_TEST_PASSWORD` (Testuser, Pro) and signed out. The promo code wasn't touched. Adding the same variable in Codemagic is only needed if simulator screenshots should sign in one day.
- [x] **Ship a TestFlight build with the badge, challenge and comparison XP changes** (2026-12-11, PRs #272, #273, #276) The TestFlight build from #292 (2026-12-12) includes them. App Store submission is part of the Codemagic item.
- [x] **Turn on leaked-password protection** (2026-12-11, Supabase security advisor) Confirmed 2026-12-12: the advisor no longer flags it.
