# AdMob banner ads

Decanti shows an **adaptive bottom banner** on **iOS and Android** via `@capacitor-community/admob`.

- **Free users:** banners on by default (after sign-in, main app shell).
- **Pro users:** no banners unless you opt in for QA (below).

---

## How the app decides to show a banner

| Condition | Banner? |
| --------- | ------- |
| Mobile web / browser | No — native only |
| Auth / login screen | No |
| **Pro** subscriber | No (unless `VITE_ADMOB_SHOW_FOR_PRO=true`) |
| Free signed-in user, main app | Yes — if SDK init + consent allow |
| Google's SDK says `canRequestAds` is false | No — nothing is requested, and no space is kept for a banner |
| `VITE_ADMOB_TEST_MODE=false` but no `VITE_ADMOB_BANNER_*` | No — fails closed |

Flow: consent check at launch, for everyone (`src/lib/adConsent.ts`) → `startBannerAds()` → consent form if required → Apple's tracking prompt unless Purpose 1 was refused → `AdMob.initialize()` → `showBanner()` with adaptive size. The native view sits **above** the WebView; `--banner-ad-height` pads your scrollable content.

---

## Test ads while you are Pro

Production policy is **no ads for Pro**. To verify banners on a Pro account (TestFlight / internal builds):

1. In `.env.local` (and Codemagic env for mobile builds), set:
   ```bash
   VITE_ADMOB_SHOW_FOR_PRO=true
   ```
2. Rebuild: `npm run build:mobile && npm run cap:sync` → new native build.

Leave this **unset** for App Store / Play releases you ship to paying subscribers.

With test mode default on, you still see **Google “Test Ad”** creatives — not your revenue yet.

### Debug probe (QA only)

The on-screen `[test env=…]` chip is controlled by **`VITE_ADMOB_DEBUG_PROBE=true`**. Leave it **unset** for App Store release candidates (see `mobile/RELEASE_CHECKLIST.md`). Test ad mode alone does **not** show the probe anymore.

---

## Walkthrough: revenue-generating ads

### 1. Google AdMob account

1. Go to [admob.google.com](https://admob.google.com/) and sign in with a Google account you control for payouts.
2. Complete **payments** profile (tax, bank / payment method). You must do this before you can be paid.
3. Accept AdMob terms.

### app-ads.txt

`public/app-ads.txt` is served at `https://decantiwine.com/app-ads.txt` and names the publisher id `pub-5228268438882570`. AdMob checks it against the **developer website** on each store listing, so set that to `https://decantiwine.com` in App Store Connect and Play Console. Then in AdMob → **Apps → app-ads.txt**, check the status reads *Verified* (it can take a day).

### 2. Register the app (once per store)

In AdMob → **Apps** → **Add app**:

| Store    | Already published? | App name   | Package / bundle ID        |
| -------- | ------------------ | ---------- | -------------------------- |
| **iOS**  | Yes (TestFlight/App Store) | Decanti    | `com.northline.decanti`    |
| **Android** | Yes (Play / sideload) | Decanti    | `com.northline.decanti`    |

AdMob gives you an **App ID** per platform (format `ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`).  
This is **not** the same as a banner **ad unit** id.

### 3. Create banner ad units

For each app in AdMob:

1. **Ad units** → **Add ad unit** → **Banner**.
2. Name them e.g. `Decanti iOS banner` / `Decanti Android banner`.
3. Copy each **Ad unit ID** (`ca-app-pub-…/…`).

### 4. Wire App IDs into native projects

Replace the **Google sample** application IDs in the repo:

**Android** — `android/app/src/main/res/values/strings.xml`:

```xml
<string name="admob_app_id">ca-app-pub-YOUR_PUBLISHER~YOUR_ANDROID_APP_ID</string>
```

(`AndroidManifest.xml` already points at `@string/admob_app_id`.)

**iOS** — `ios/App/App/Info.plist`:

```xml
<key>GADApplicationIdentifier</key>
<string>ca-app-pub-YOUR_PUBLISHER~YOUR_IOS_APP_ID</string>
```

### 5. Wire ad unit IDs into the web build (Vite)

These are baked in at **build time** for mobile (`npm run build:mobile`).

**Local** — `.env.local`:

```bash
VITE_ADMOB_BANNER_IOS=ca-app-pub-xxxxxxxx/yyyyyyyyyy
VITE_ADMOB_BANNER_ANDROID=ca-app-pub-xxxxxxxx/zzzzzzzzzz
VITE_ADMOB_TEST_MODE=false
# VITE_ADMOB_SHOW_FOR_PRO=true   # QA only; omit for release
```

**Codemagic** — Team settings → Environment variables → group **`decanti_env`** (same group as Supabase in `codemagic.yaml`):

| Variable | Example | Secure? |
| -------- | ------- | ------- |
| `VITE_ADMOB_BANNER_IOS` | `ca-app-pub-1234567890123456/1111111111` | No (not secret) |
| `VITE_ADMOB_BANNER_ANDROID` | `ca-app-pub-1234567890123456/2222222222` | No |
| `VITE_ADMOB_TEST_MODE` | `false` when earning real revenue; omit or `true` for Google test ads | No |
| `VITE_ADMOB_SHOW_FOR_PRO` | `true` only while **you** test on Pro TestFlight; remove before public release | No |

Codemagic runs `npm run build:mobile`, which loads these via Vite at compile time — changing them requires a **new build**, not just a web deploy.

**Windows local Android debug:** copy the same keys into `.env.local`, then `npm run cap:sync` and run from Android Studio/emulator.

If `VITE_ADMOB_TEST_MODE=false` and a banner id is missing, the app **will not** request ads (by design).

### 6. iOS: SKAdNetwork + privacy

1. Open [AdMob iOS quick-start — Info.plist](https://developers.google.com/admob/ios/quick-start#update_your_infoplist).
2. `SKAdNetworkItems` in `Info.plist` is Google’s current AdMob list from [Privacy strategies](https://developers.google.com/admob/ios/privacy/strategies). Keep `GADApplicationIdentifier` as `ca-app-pub-5228268438882570~1709768455`.
3. **App Store Connect** → your app → **App Privacy**: Identifiers (Device ID) and Usage Data (Advertising Data), used for Third-Party Advertising, **used for tracking = Yes**. Tracking must be **Yes** before submitting a build that shows the prompt.
4. `NSUserTrackingUsageDescription` is set in `Info.plist`. On iOS, free users see the App Tracking Transparency prompt after the Google consent step (`ensureTrackingAuthorization` in `src/lib/bannerAds.ts`), unless GDPR applies and they refused Purpose 1 (storage on the device), as Google recommends. Allowed: personalized ads. Denied or restricted: AdMob serves limited, non-personalized ads. Pro users never see it because banners don't start for them, and nobody signed in does before their plan has been read.
5. If the consent check or form fails or times out, the app reads `canRequestAds`, which then holds the last session's answer. True: banners are requested, and Google's SDK applies the stored choices. False, as on a first launch that fails: no ad is requested. Non-personalized ads (`npa`) are not a way round this, because they need consent too (#558).

### 7. Consent (UMP) — required in EU/UK and similar

1. AdMob → **Privacy & messaging** → create **GDPR** message for your app(s).
2. Publish the message. The app calls `requestConsentInfo` once at every launch, on any plan, and `showConsentForm` before loading ads for a free account.
3. **Ad privacy choices:** Google requires a way back to the form. The row in More → Help & about shows only while the SDK's `privacyOptionsRequirementStatus` is `REQUIRED`, on any plan, and opens `showPrivacyOptionsForm`. With no message published it never shows.
4. **Test it anywhere with a test-ad build** (`VITE_ADMOB_TEST_MODE` not `false`), which asks for consent and tracking like a release:

   | Variable | Value |
   | -------- | ----- |
   | `VITE_ADMOB_CONSENT_GEOGRAPHY` | `eea`, `us` (a regulated state) or `other` |
   | `VITE_ADMOB_CONSENT_TEST_DEVICES` | the hashed device ids, separated by commas |

   Google's SDK prints a phone's id in the Xcode console or logcat on the first launch ("To enable debug mode for this device, set…"). Simulators and emulators need none. A build with real ad units, which is every release, ignores both variables. To start over, delete the app and install it again. The SDK answers "not required" everywhere until AdMob has approved the account. In a test-ad build Pro accounts count as free, so check Pro's "no form, no banner" on a build with real units.
5. **The plugin patch:** `@capacitor-community/admob` reports `canRequestAds` and the requirement status only when the update succeeds. `scripts/patch-admob-consent-state.mjs` adds `getConsentState` on iOS and Android, on `npm ci` and before the iOS sync. If a plugin update stops it from applying, the install fails on purpose: fix the patch, since without it the app asks for no ads.

### 8. Build and ship

```bash
npm install
npm run cap:sync   # or npm run cap:sync in your CI after build:mobile
```

Then **new iOS TestFlight / Play** builds. Ads do not update via web-only deploy — native binary must include SDK + env at build time.

### 9. Confirm revenue path

| Check | What to expect |
| ----- | -------------- |
| AdMob dashboard | Impressions and estimated earnings lag (often hours). |
| Test ads | With `VITE_ADMOB_TEST_MODE` not `false` off and **test** units, you see “Test Ad” — **no** revenue. |
| Production | Real units + real app IDs + `VITE_ADMOB_TEST_MODE=false` → real impressions count toward pay. |
| Pro users | With `VITE_ADMOB_SHOW_FOR_PRO` unset, Pro never loads banners. |

### 10. “Account not approved yet” (dashboard was approved, then pending again)

This string comes from **Google’s ad servers**, not from Decanti code. It often appears after **AdMob account settings change** — especially **Account → Seller information (sellers.json)** switching between **Confidential** and **Transparent** (identity/domain checks), plus app link edits, payments/tax, or Policy center items. This is unrelated to how the in-app banner looks.

**Seller information (sellers.json) — not in-app ad styling**

- **Transparent:** your business name (and optional verified domain) can appear in Google’s public [sellers.json](https://storage.googleapis.com/adx-rtb-dictionaries/sellers.json). Google may run **identity verification** when you switch here; approval can follow once that finishes.
- **Confidential:** less disclosure in sellers.json; some buyers still require Transparent for high fill — that’s a business choice, not a Decanti setting.
- After you **Save** a change, verification can flip to **in progress** again even if you were approved before. **Don’t toggle Confidential ↔ Transparent** while home still says “isn’t approved yet”; pick one, complete Payments/legal name if prompted, optionally add **Verify** on a domain you control, then wait.

**In AdMob console**

1. **Policy center** — resolve any holds; “being verified” can return after seller-info or app changes.
2. **Payments** — legal name matches what you expect in sellers.json when Transparent.
3. **Apps → Decanti (iOS)** — app linked to `com.northline.decanti`; unit active.
4. Avoid repeated Save churn on Account settings while under review.

**While verification is pending**

- Set Codemagic `VITE_ADMOB_TEST_MODE=true` (or omit it) so builds use **Google test ads** and layout can be checked.
- Unset `VITE_ADMOB_DEBUG_PROBE` on builds you use daily (no red error chip).
- When prod is `false` and Google returns “account not approved”, the app **clears the bottom gutter** (no dashed placeholder).

Real **production** revenue needs dashboard **Ready / approved** again; that is not something a new TestFlight build can force.

### 11. “Publisher data not found” (iOS probe shows `failed — …`)

This comes from **Google’s ad servers**, not from Capacitor. The native banner **did** load and the SDK returned `bannerAdFailedToLoad`.

| Probe prefix | Meaning |
| ------------ | ------- |
| `[test]` | JS bundled **Google demo** banner unit (`…/2934735716`). You should see a “Test Ad” label when fill works. |
| `[prod]` | JS bundled **Decanti** unit (`…/1899228305`). AdMob often returns *Publisher data not found* until the account and unit are fully active. |

**If Tester A still shows `waiting SDK` but Tester B shows this error:** both can be on the same build — one device may hit the failure path faster while the other is still in the 8s watchdog. The important part is the **`[prod]` vs `[test]`** prefix on the chip (after the next build).

**When `[prod]`:**

1. In Codemagic group **`decanti_env`**, set `VITE_ADMOB_TEST_MODE=true` (or omit it — default is test) until you see fill; only set `false` when you want real revenue units.
2. In [AdMob](https://apps.admob.com): finish payments/tax, clear Policy center issues, link the iOS app to bundle `com.northline.decanti` and your App Store listing.
3. New banner units can take **up to an hour** (sometimes longer) before they serve.

**When `[test]`** and it still fails: the CI build should use Google’s sample **app** id in `Info.plist` (`configure-admob-ios-app-id.mjs`). Trigger a fresh iOS build after merge.

With `VITE_ADMOB_TEST_MODE=false`, a failed production load keeps a **reserved bottom slot** (no Google test creative) unless you opt in with `VITE_ADMOB_PRODUCTION_TEST_FALLBACK=true` for pipeline QA.

### 12. Common pitfalls

- **`initialize()` before UMP consent** — request consent first, then `initialize()` + `showBanner()` (see `bannerAds.ts`).
- **Production unit, no fill** — new AdMob apps often show no banner until verified; leave `VITE_ADMOB_TEST_MODE` unset (Google test ads) until you see a banner, or use the app’s built-in test fallback when production fails.
- **iOS native tab bar** — banner must sit above the Capawesome `UITabBar` (z-order patch runs in `postinstall` / `cap:sync`).
- **`isTesting: true` on iOS** — the Capacitor AdMob plugin forces an Android test unit; use `isTesting: false` with the iOS Google demo ad unit id from `adConfig.ts`.
- **Wrong Google demo publisher id** — iOS fixed banner must use `ca-app-pub-3940256099942544/2934735716` (see [Google iOS test ads](https://developers.google.com/admob/ios/test-ads)); the older `3940256089942544` prefix can return *Publisher data not found* even in “test mode”.
- Using **ad unit** id in `Info.plist` / `strings.xml` (must be **app** id).
- Shipping with Google’s **sample** app IDs in store builds.
- Forgetting to set env vars on **Codemagic** so release builds still use test logic or empty units.
- Linking AdMob app to wrong bundle id / package name.

---

## Layout note

The banner is a **native overlay** above the WebView. `bannerAds.ts` sets `--banner-ad-height` on `<html>` so scrollable content clears the ad and sits above the tab bar (native Liquid Glass tab bar on iOS).
