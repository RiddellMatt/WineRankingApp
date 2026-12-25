# 3. Data rules

Checked 2026-12-24. What the proof words mean: [README](README.md). The public promise is the [privacy policy](../../public/privacy.html).

## What is kept, and for how long

The database and photos are in Supabase's Canada (Central) region (Live). "Account" means kept until the account is deleted: only three timed jobs run, and none clears these (Live: job list).

| Data | Kept for | Proof |
|---|---|---|
| Email, display name, profile photo, quiz answers, settings | Account | Live: `profiles`, `avatars` |
| Wines: ratings, notes, places, prices, photos, friends tagged | Account, or until the wine or photo is removed | Live: `wines`, `wine-photos`. Code: [`winePhotos.ts`](../../src/lib/winePhotos.ts) |
| Friends, blocks, reports, reactions, activity, notifications, badges | Account | Live: tables |
| Shared wines, their cards, and top 10 lists | Account; can't be taken back earlier (#552) | Live: no delete rule |
| Photos sent for an AI scan | Deleted when the scan ends; leftovers within about two days | Code: `scan-photo-cleanup.test.ts`. Live: the daily job ran 12-22, 12-23 and 12-24, and the bucket was empty |
| Scan counts and timings, and which label fields were corrected (no photo, no wine text) | Account | Live: `ai_scan_events`, `ai_scan_corrections` |
| Push token, phone's time zone, a random ID for the install (used for invites) | Account; the token goes sooner when push is turned off | Live: `push_device_tokens`, `profile_devices`. Code: `register-push-token` |
| Trial dates, Pro status, promo code used | Account | Live: `pro_trials`, `promo_code_redemptions` |
| Guest accounts nobody comes back to | No clean-up | Live: job list |
| Database backups | Unknown | Not checked: Supabase dashboard only |

Photos are redrawn before upload, which drops hidden details such as where they were taken (Code: [`imageResize.ts`](../../src/lib/imageResize.ts)).

## Who receives it

| Who | What | Proof |
|---|---|---|
| Supabase | Everything above | Live |
| Google Gemini | The scan photo and our question, without name, email or account ID | Code: [`geminiVision.ts`](../../supabase/functions/_shared/geminiVision.ts) |
| PostHog (US) | What was used, app version, crashes, account ID. No email, notes or photos. Internet addresses are dropped and screen recording is off | Code: [`analytics.ts`](../../src/lib/analytics.ts). Live: project settings |
| RevenueCat, Apple, Google | Purchases, with the account ID | Code: [`revenueCat.ts`](../../src/lib/revenueCat.ts) |
| Google AdMob (free accounts) | Device ID and ad data, after consent and tracking choices | Code: [`bannerAds.ts`](../../src/lib/bannerAds.ts), `ad-start.test.ts` |
| Photon, run by Komoot | Place searches; the phone's position only after "Use current location" | Code: [`placeSearch.ts`](../../src/lib/placeSearch.ts) |
| Resend | Email address, for account emails | Record: 2026-12-12 |
| GitHub Pages | Visits to decantiwine.com | Code: [`deploy.yml`](../../.github/workflows/deploy.yml) |

**Gemini tier.** The key was on Google's Free tier with no billing on 2026-12-12 (Record), and #597 says the same on 2026-12-24. On that tier Google may use photos to improve its products, and people may review them; on a paid tier it doesn't use them that way ([Google's terms](https://aistudio.google.com/docs/terms), read 2026-12-24). This may change with #597. The tier itself: Not checked, AI Studio only.

## What deleting an account removes

- The sign-in, every table row tied to it, and its files in all four photo stores. Code: [`delete-account`](../../supabase/functions/delete-account/index.ts). Live: the deployed copy matches, and the table links delete with the account.
- The copies on the phone. Code: [`clearLocalAccount.ts`](../../src/lib/clearLocalAccount.ts).
- **It leaves:** the wine name in notices friends already got, the bare account ID in friends' wines that tagged the person (Live: table links), PostHog events (removed on request), and purchase records at RevenueCat, Apple and Google. Code: nothing in `delete-account` contacts them. A full deletion wasn't run for this page.

## Mismatches for Matt

Between the app and the policy, the [privacy manifest](../../ios/App/App/PrivacyInfo.xcprivacy) or the App Privacy answers planned in [launch readiness](../LAUNCH_READINESS.md) (section b.2). Nothing was changed. What is entered in App Store Connect: Not checked, no record of it here.

1. **Photos.** The manifest says they aren't linked to the person. Wine and profile photos are stored under the account.
2. **Location.** The manifest and answers say coarse. "Use current location" sends the position unrounded, which Apple counts as precise at three or more decimals.
3. **Notes, ratings and places** (Apple: Other User Content) are in neither the manifest nor the answers.
4. **Name and account ID** (Apple: Name, User ID) are in neither.
5. **Device ID** is declared for ads only. The push token and install ID are used to run the app.
6. **Friends and links.** The policy says data is shared only with service providers. Friends see the cellar, notes and photos, and a shared link is public (#550).
7. **Stored photos.** The policy mentions scan photos, not that wine and profile photos are kept, or that anyone with a photo's address can open it.
8. **Left out of the policy:** Resend and GitHub Pages (companies); the install ID, time zone, blocks and reports (data).
9. **Deletion.** The [delete-account page](../../public/delete-account.html) says nothing stays in the database. See "It leaves" above.
10. **Gemini.** The policy doesn't say what Google may do with photos on the Free tier (#597).
11. **"Anonymous usage stats"** is the switch's name in the app. The events carry the account ID, as the policy says.
12. **How long and where.** The policy gives no storage times or countries (Canada and the US).
13. **iPhone photo permission** mentions scanning only, not wine and profile photos.

The rest agrees: email, purchases, usage, crashes, ad data and tracking.

## Privacy laws that may apply

**Not legal advice.** General knowledge, not checked by a lawyer or against the current law. Which countries the app will be sold in: Not checked, App Store Connect only.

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
