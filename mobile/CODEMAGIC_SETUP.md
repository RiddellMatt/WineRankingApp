# Codemagic — iOS TestFlight without a Mac

Decanti uses **Codemagic** cloud Mac builders to produce signed iOS IPAs and upload them to **TestFlight**. You can develop on Windows/Android Studio and still ship to the App Store.

Android Play Store builds are optional in the same `codemagic.yaml` (second workflow).

## What you need

| Item | Cost | Purpose |
|------|------|---------|
| [Apple Developer Program](https://developer.apple.com/programs/) | $99/yr | App Store + TestFlight |
| [Codemagic account](https://codemagic.io/) | Free tier available | Cloud Mac CI |
| App Store Connect app record | — | Bundle ID `com.northline.decanti` |

> **Pro is an in-app purchase.** iOS uses StoreKit and Android uses Google Play Billing, both through RevenueCat. Without the RevenueCat key a build says purchases are unavailable.

## 1. Apple Developer + App Store Connect

1. Enroll in the Apple Developer Program.
2. **Certificates, Identifiers & Profiles → Identifiers** — register App ID `com.northline.decanti`.
3. Enable **Sign in with Apple** on the App ID (required when offering Google sign-in). Full Supabase + Services ID steps: [APPLE_SIGN_IN.md](./APPLE_SIGN_IN.md).
4. **App Store Connect → Apps → +** — create **Decanti** with bundle ID `com.northline.decanti`.
5. Note the numeric **Apple ID** (General → App Information). Update `APP_STORE_APPLE_ID` in `codemagic.yaml`.
6. **TestFlight → Internal Testing** — create a group (e.g. **Internal Testers**) and add testers. Internal groups receive builds automatically; do not list them under `beta_groups` in `codemagic.yaml` (Apple rejects explicit assignment).

## 2. App Store Connect API key (for Codemagic)

1. App Store Connect → **Users and Access → Integrations → App Store Connect API**.
2. Generate a key with **App Manager** access. Download the `.p8` file once.
3. Save **Issuer ID**, **Key ID**, and the `.p8` file.

## 3. Connect the repo to Codemagic

1. Codemagic → **Add application** → connect `RiddellMatt/WineRankingApp`.
2. Codemagic detects `codemagic.yaml` on the default branch after merge.

## 4. Codemagic Team settings

### App Store Connect integration

Team settings → **Team integrations → Developer Portal → Manage keys**:

| Field | Value |
|-------|--------|
| Key name | `decanti_asc` (must match `codemagic.yaml`) |
| Issuer ID | from App Store Connect |
| Key ID | from App Store Connect |
| .p8 file | downloaded API key |

### iOS code signing (automatic)

Team settings → **codemagic.yaml settings → Code signing identities**:

1. **iOS certificates** → **Generate certificate** → type **Apple Distribution**, API key `decanti_asc`.
2. **iOS provisioning profiles** → **Fetch profiles** → select **App Store** profile for `com.northline.decanti`.

Codemagic matches `distribution_type: app_store` and `bundle_identifier` from `codemagic.yaml` — no manual profile references needed in the YAML.

### Environment variable group: `decanti_env`

Team settings → **Environment variables** → group `decanti_env`:

| Variable | Value |
|----------|--------|
| `VITE_SUPABASE_URL` | `https://wqkllahjpusemdpznxfb.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | your Supabase anon key |

Mark both as **Secure**.

### Supabase redirect URL (native app)

Dashboard → **Authentication → URL Configuration** — ensure this is listed:

```
com.northline.decanti://login-callback
https://decantiwine.com/login-callback.html
```

## 5. First iOS build

1. Merge `codemagic.yaml` to `main` (or start the workflow manually from Codemagic).
2. Open the **iOS TestFlight** workflow → **Start new build**.
3. On success, the IPA uploads to App Store Connect → **TestFlight**.
4. Add yourself as an internal tester in App Store Connect → install via the TestFlight app on iPhone.

Test **Continue with Google** on the TestFlight build (uses the native deep link).

## 6. Optional — Android Play internal track

Only needed if you want Codemagic to upload AABs (you can also build locally in Android Studio).

1. Create a Play Console app with package `com.northline.decanti`.
2. Create a Google Cloud service account with Play Console API access; download JSON credentials.
3. Codemagic → environment group `google_play` → variable `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` (paste JSON, secure).
4. Generate/upload a release keystore under **Code signing identities → Android keystores**, reference name `decanti_keystore`.

Then run the **Android Play internal track** workflow.

## 7. Simulator screenshots (`ios-sim-screens`)

Builds the app for the iOS simulator and takes screenshots of a fixed set of screens, so changes can be checked in the real iOS engine (WebKit) without a phone. No signing, no upload, nothing reaches TestFlight.

- **Started by hand only.** It has no push trigger. Claude recommends a run at a checkpoint (before a TestFlight build, or after a batch of screen changes) and asks before starting one.
- **Cost:** about 8–12 build minutes on one iPhone (iPhone SE by default). It stops at 20 minutes.
- **What it shows:** a sample cellar (`VITE_SCREENSHOT_MODE=1`, `src/lib/screenshotMode.ts`), with no Supabase keys, so nothing touches real data. Screens: cellar, add wine, year recap, and a badge plus level-up toast batch, in light and dark appearance. The profile needs a signed-in account, so it isn't included.
- **Run it:** Codemagic → app → Start new build → workflow **iOS simulator screenshots**, branch to check. Set `SIM_DEVICES` to `iPhone SE|Pro Max` to add the large phone, or `SIM_SCREENS` to a shorter list.
- **Results:** PNGs in the build's artifacts (`screenshots/`).

## 8. Recommended release order

1. Complete this Codemagic setup → TestFlight internal builds.
2. **Pro:** RevenueCat / StoreKit on iOS (`mobile/REVENUECAT_SETUP.md`).
3. **Android:** Play internal testing (local Android Studio or Codemagic workflow).

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Build fails at signing | Regenerate/fetch Distribution cert + App Store profile in Codemagic |
| `get-latest-app-store-build-number` fails | Set correct `APP_STORE_APPLE_ID` in `codemagic.yaml` |
| Google sign-in fails on TestFlight | Confirm Supabase redirect URL + Google OAuth test users |
| Codemagic post-process **422 export compliance** | App Store Connect → TestFlight → build → **Provide Export Compliance** (standard HTTPS only). Rebuilds with `ITSAppUsesNonExemptEncryption` in `Info.plist` declare this automatically. Keep `submit_to_testflight: false` until you need **External** TestFlight beta review. |
| `unknown variable group(s): google_play` | Either merge a `codemagic.yaml` without `google_play` (build AAB only) or create personal **Environment variables** group `google_play` with `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` |
| Blank app / no backend | Check `decanti_env` group has both `VITE_*` variables |
| Subscribe says purchases are unavailable | The build has no RevenueCat key. Add `VITE_REVENUECAT_IOS_API_KEY` / `VITE_REVENUECAT_ANDROID_API_KEY` to `decanti_env` |

See also: `mobile/STORE_RELEASE.md`, `mobile/RELEASE_CHECKLIST.md`.
