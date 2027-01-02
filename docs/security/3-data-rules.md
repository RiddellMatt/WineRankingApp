# 3. Data rules

Checked 2026-12-24, and brought up to date 2026-12-30. What the proof words mean: [README](README.md). The public promise is the [privacy policy](../../public/privacy.html).

## What is kept, and for how long

The database and photos are in Supabase's Canada (Central) region (Live). "Account" means kept until the account is deleted: only three timed jobs run, and none clears these (Live: job list).

| Data | Kept for | Proof |
|---|---|---|
| Email, display name, profile photo, quiz answers, settings | Account | Live: `profiles`, `avatars` |
| Wines: ratings, notes, places, prices, photos, friends tagged | Account, or until the wine or photo is removed | Live: `wines`, `wine-photos`. Code: [`winePhotos.ts`](../../src/lib/winePhotos.ts) |
| Friends, blocks, reports, reactions, activity, notifications, badges | Account | Live: tables. How a report is handled: [reports](../REPORTS.md) |
| Evidence: a copy of a reported account's files, profile, wines, shares and email, only when the law or police require it (#828) | 1 year after the report to NCMEC, then deleted by hand, even if the account is deleted ([reports](../REPORTS.md)) | Code: `evidence-database` test. Live since 2027-01-01: the private bucket and its database functions. In use only once `hold-evidence` is deployed |
| A report after one of its accounts was deleted: the report, its note and the content it is about (#1138) | 90 days from the first deletion, then deleted by the daily job; longer only if Matt marks it for the law ([reports](../REPORTS.md)) | Code: `report-holds-database` test. Live since 2027-01-02 |
| Shared wines, their cards, and top 10 lists | Account; can't be taken back earlier (#552) | Live: no delete rule |
| Photos sent for an AI scan | Deleted when the scan ends; leftovers within about two days | Code: `scan-photo-cleanup.test.ts`. Live: the daily job ran 12-22, 12-23 and 12-24, and the bucket was empty |
| Scan counts and timings, and which label fields were corrected (no photo, no wine text) | Account | Live: `ai_scan_events`, `ai_scan_corrections` |
| Push token, phone's time zone, a random ID for the install (used for invites) | Account; the token and time zone go sooner if Apple or Google says the token no longer works | Live: `push_device_tokens`, `profile_devices`. Code: `register-push-token`, `dispatch-notification-push` |
| Trial dates, Pro status, promo code used | Account | Live: `pro_trials`, `promo_code_redemptions` |
| Guest accounts nobody comes back to | No clean-up | Live: job list |
| Database backups | Made daily, kept 7 days. Photos aren't in them, so a lost photo can't be brought back | Record: Matt read the Supabase dashboard on 2026-12-29 |

Photos are redrawn before upload, which drops hidden details such as where they were taken (Code: [`imageResize.ts`](../../src/lib/imageResize.ts)).

## Who receives it

| Who | What | Proof |
|---|---|---|
| Supabase | Everything above | Live |
| Apple's push service (iPhone), Firebase Cloud Messaging (Android) | The push token and the notice's text, which can include a friend's name and a wine name | Code: [`pushSend.ts`](../../supabase/functions/_shared/pushSend.ts), [`pushMessage.ts`](../../supabase/functions/_shared/pushMessage.ts) |
| Google Gemini | The menu, shelf or label photo and our question, without name, email or account ID, and only after the person allows it in the app. The server doesn't check that; builds from before #616 don't ask | Code: [`geminiVision.ts`](../../supabase/functions/_shared/geminiVision.ts), [`aiScanConsent.ts`](../../src/lib/aiScanConsent.ts), `ai-scan-consent.test.ts` |
| PostHog (US) | What was used, app version, crashes, account ID, and which ad or link led to the install. No email, notes or photos. Internet addresses are dropped and screen recording is off | Code: [`analytics.ts`](../../src/lib/analytics.ts), [`installSource.ts`](../../src/lib/installSource.ts). Live: project settings |
| RevenueCat, Apple, Google | Purchases, with the account ID. On iPhone, Apple's token for which App Store ad led to the install (it doesn't name the person) | Code: [`revenueCat.ts`](../../src/lib/revenueCat.ts) |
| Google AdMob (free accounts) | Device ID and ad data, after consent and tracking choices | Code: [`bannerAds.ts`](../../src/lib/bannerAds.ts), `ad-start.test.ts` |
| Photon, run by Komoot | Place searches; the phone's position only after "Use current location" | Code: [`placeSearch.ts`](../../src/lib/placeSearch.ts) |
| Resend | Email address, for account emails. Since 2026-12-29 (#617), for each alert about a new report, its ID, reason and time and the week's count, with no name and no note | Record: 2026-12-12. Live: `report_alert` applied 2026-12-29, and its test email arrived. Code: `report-alert-database` test |
| Cloudflare Pages | Visits to decantiwine.com | Code: [`deploy.yml`](../../.github/workflows/deploy.yml) |

**Gemini tier.** The key was on Google's Free tier with no billing on 2026-12-12 (Record), and #597 says the same on 2026-12-24. Matt turned billing on on 2026-12-26, with a prepaid $25 cap (Record: #597). On the Free tier Google may use photos to improve its products, and people may review them; on a paid tier it doesn't use them that way ([Google's terms](https://aistudio.google.com/docs/terms), read 2026-12-24). The key's project, WineRankingApp, shows Tier 1, a paid tier (Record: Matt read it in AI Studio on 2026-12-26).

The same terms say only Paid Services may be used when making an app available to users in the European Economic Area, Switzerland or the UK, and not to send personal information to the unpaid services (read 2026-12-25; our reading, not legal advice). This bears on #597, on which countries the app is released in, and on the law table below. The app says that scan photos go to Google and asks before the first one (#616); a no is kept, and menus and labels are then read on the phone. Its words, and the privacy policy's, describe the paid tier: they are true because billing is on (#597), and would stop being true on the Free tier.

## What deleting an account removes

- The sign-in, every table row tied to it, and its files in all four photo stores. Code: [`delete-account`](../../supabase/functions/delete-account/index.ts). Live on 2026-12-24, before #615: the deployed copy matched, and the table links delete with the account.
- The copies on the phone. Code: [`clearLocalAccount.ts`](../../src/lib/clearLocalAccount.ts).
- **It leaves:** anything held as evidence (#828, table above), a report that involves the account and the content it is about, for 90 days (#1138, table above), the wine, badge or journey name in notices friends already got, wines friends saved from the person's cellar (a note saved before #1105, or by an app version without it, can carry the person's name; Code: [`wishlist.ts`](../../src/lib/wishlist.ts)) and cards friends shared of those wines (Code: [`ActivityFeed.tsx`](../../src/components/ActivityFeed.tsx), [`wineShare.ts`](../../src/lib/wineShare.ts)), the bare account ID in friends' wines that tagged the person (Live: table links), PostHog events (removed on request), entries in the sign-in log (#621, next line), and purchase records at RevenueCat, Apple and Google. Code: nothing in `delete-account` contacts them, except Apple about Sign in with Apple (last line). A full deletion wasn't run for this page.
- **The sign-in log** (#621): Supabase keeps its own logs of sign-in events and, until 2026-12-27, also wrote a copy to our database. Matt switched the copy off that day and the one-time clean-up was applied (Live: a test sign-in at 04:46 UTC on 2026-12-28 wrote no entry; `auth.audit_log_entries` held 1,491 entries before `clear_sign_in_log` and 0 after. Code: `sign-in-log-cleanup` test). Our database now keeps none; Supabase's own logs still do (Live: Matt saw the test sign-in on the dashboard's Auth Logs page the same day), and deleting an account doesn't clear those. For how long: Not checked, Supabase dashboard only.
- **Sign in with Apple** (#615): on iPhone, Apple's sheet confirms the deletion and the server asks Apple to revoke Decanti's access. No Apple token is stored. If that can't be confirmed (Android, a closed sheet, an error), the account is still deleted and the app says how to remove Decanti from the Apple Account. Code: [`appleRevoke.ts`](../../supabase/functions/_shared/appleRevoke.ts), `delete-account-apple.test.ts`, with Apple faked. Deleted a real Apple account on an iPhone, 2026-12-30 (build 131), with no Apple warning; that Decanti left the Settings list is still to be confirmed. The secrets are set, the function is live and TestFlight build 131 has the app's part.
- **A guest account left behind** (#1030): deleted the same way by the daily clean-up, 30 days after all its wines were brought into another account, and only while that account holds each of them with the same values. A guest whose wines never moved, a wine that differs in any way, a ban on it or on the account that took them, or any doubt, keeps it. Code: [`leftoverGuests.ts`](../../supabase/functions/_shared/leftoverGuests.ts), `leftover-guests-database` test. It only counts until Matt turns it on.

## Where this and the public promises differ

13 were found: [privacy mismatches](6-privacy-mismatches.md) says where each stands.

## Privacy laws that may apply

**Not legal advice.** General knowledge, not checked by a lawyer or against the current law. Decanti is set to be sold in the United States only (Record: Matt changed it from all countries on 2026-12-29).

| Where | Law | Why it may matter |
|---|---|---|
| EU, Iceland, Norway, Liechtenstein | GDPR | Applies to small companies too: a reason for each use, copies and deletion on request, contracts with providers, notice of a breach |
| UK, Switzerland | UK GDPR, FADP | Much the same |
| California | CCPA | Aimed at larger companies; ad tracking can count as "sharing" |
| Other US states | State privacy laws | Limits differ; some have no revenue limit |
| South Carolina | Breach notice law | We are based here |
| Canada | PIPEDA | The data is stored there, and there may be users there |
| US | COPPA | Covers children under 13. The policy says the app isn't for them |
| Brazil, Australia and others | LGPD, Privacy Act | If the app is sold there |
