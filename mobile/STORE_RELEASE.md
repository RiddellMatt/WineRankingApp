# Decanti — App Store & Play Store release path

Decanti ships as a **native mobile app** (iOS + Android) using **Capacitor** to wrap the existing React UI. Supabase remains the backend.

Before a store submission, run through **[RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md)** (Phase 1: ads, Pro, env vars).

## Prerequisites

| Tool | iOS | Android |
|------|-----|---------|
| Node.js 20+ | ✓ | ✓ |
| Xcode 15+ (optional) | ✓ | — |
| **Codemagic** (no Mac) | ✓ | optional |
| Apple Developer Program ($99/yr) | ✓ | — |
| Android Studio | — | ✓ |
| Google Play Console ($25 one-time) | — | ✓ |

> **No Mac?** Use `codemagic.yaml` + `mobile/CODEMAGIC_SETUP.md` for TestFlight builds from Windows.

## 1. Build the native shell

```bash
npm install
npm run cap:sync          # builds mobile bundle + copies to ios/ and android/
node scripts/configure-deeplinks.mjs
```

Open native IDEs:

```bash
npm run cap:ios           # opens Xcode
npm run cap:android       # opens Android Studio
```

Run on simulator/device from the IDE, or:

```bash
npx cap run ios
npx cap run android
```

## 2. Environment variables

Create `.env` in the project root (used at Vite build time):

```env
VITE_SUPABASE_URL=https://wqkllahjpusemdpznxfb.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

`VITE_SUPABASE_ANON_KEY` keeps its old name but holds the **publishable** key, from Supabase → **Settings → API Keys**. Never put the **secret** key (`sb_secret_…`) here: it would ship inside the app.

Rebuild after changing env: `npm run cap:sync`.

## 3. Supabase Auth (Google + Apple)

**Authentication → URL Configuration → Redirect URLs** — add:

```
com.northline.decanti://login-callback
https://decantiwine.com/reset-password.html
```

The second line is for password reset emails (see below).

### Password reset (email accounts)

"Forgot password?" on the email sign-in screen sends a reset email with a 6-digit code
and a link. The code is typed straight into the app. The link opens
`https://decantiwine.com/reset-password.html`, which opens the app at
`com.northline.decanti://reset-password`. Either way the person then chooses a new password.

1. **Custom SMTP (required).** Supabase's built-in email service only sends to members
   of your Supabase team, a few emails an hour. Set up an email provider (Resend, Postmark,
   AWS SES…) under **Authentication → Emails → SMTP Settings**, then raise
   **Authentication → Rate Limits → emails per hour** from 30.
2. **Redirect URL (required).** Add `https://decantiwine.com/reset-password.html` as above.
3. **Reset email template (required for the code).** In **Authentication → Emails → Reset Password**,
   set the body to show the code, with the link as a backup:

   ```html
   <h2>Reset your Decanti password</h2>
   <p>Enter this code in the app:</p>
   <p style="font-size:28px;font-weight:600;letter-spacing:6px">{{ .Token }}</p>
   <p>Or <a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">reset your password with this link</a>.</p>
   ```

   The app expects 6 digits: keep **Authentication → Providers → Email → Email OTP Length** at 6
   (it's `RESET_CODE_LENGTH` in `src/lib/passwordReset.ts`). Without `{{ .Token }}` the email
   has no code and only the link works. The default link works too, but only on the phone where
   the reset was asked for, and email security scanners that open links in advance can use it up.

### Confirming an email address (#931)

With **Confirm email** on, an email sign-up and a guest saving by email each get a 6-digit code to type in the app.
Both emails must have the code and **no link**: the two are used up together, and mail scanners open links.
In **Authentication → Emails**, both with the subject `Your Decanti code`:

**Confirm sign up**

```html
<h2>Confirm your email</h2>
<p>Enter this code in Decanti:</p>
<p style="font-size:28px;font-weight:600;letter-spacing:6px">{{ .Token }}</p>
<p>Didn't ask for this? Ignore this email.</p>
```

**Change email address** (a guest saving their account)

```html
<h2>Save your Decanti account</h2>
<p>Enter this code in Decanti:</p>
<p style="font-size:28px;font-weight:600;letter-spacing:6px">{{ .Token }}</p>
<p>Didn't ask for this? Ignore this email.</p>
```

**Email OTP Length** stays at 6, and the code lasts as long as the reset code (**Email OTP Expiration**).
Before the setting goes on: apply `supabase/migrations/20270115_new_email_drops_earlier_password.sql` (#1049) and `supabase/migrations/20270119_own_email_code.sql` (#1136), and have testers update to a build with #1136: builds from before #931 have no place to type the code.

Enable **Google** and **Apple** providers in Supabase (same as web OAuth setup). Step-by-step Apple: [APPLE_SIGN_IN.md](./APPLE_SIGN_IN.md).

Run **section 5** of `supabase/run-in-sql-editor.sql` so OAuth names/avatars seed profiles.

## 4. Payments

iOS sells Decanti Pro with StoreKit and Android with Google Play Billing, both through RevenueCat (`mobile/REVENUECAT_SETUP.md`). Pro is not sold anywhere else, and the app never opens an outside checkout.

## 5. App icons & splash

Source icons: `resources/app-icons/white-source.jpg` (the default) and `red-source.jpg`

Generate store assets (optional):

```bash
npm run icons:app
npm run icons:splash
npm run cap:sync
```

(`icons:splash` regenerates the wordmark and background, light and dark, for the iOS launch screen (`LaunchWordmark.imageset`, `LaunchBackground.colorset`) and the Android splash (`splash_icon.png`). Android's colours are in `values/splash.xml` and `values-night/splash.xml`. Check with `node scripts/harness/launch.mjs`.)

## 6. iOS App Store checklist

1. **Xcode → App target → Signing & Capabilities**
   - Team: your Apple Developer team
   - Bundle ID: `com.northline.decanti` (must match `capacitor.config.ts`)
   - Enable **Sign in with Apple** capability (required when offering Google sign-in)
2. **Info.plist** — URL scheme added by `scripts/configure-deeplinks.mjs`
3. **Privacy**
   - Camera/photo usage strings if using label/menu scan (add to Info.plist when enabling native camera)
   - Privacy policy URL (required for Sign in with Apple + App Store)
4. **App Store Connect**
   - Create app record, screenshots for 6.7-inch iPhone. The archive is iPhone-only, so iPad screenshots are not part of this submission
   - Age rating questionnaire
   - Export compliance (typically "No" for HTTPS-only encryption)
5. **Build & upload**
   - **Cloud (recommended, no Mac):** `mobile/CODEMAGIC_SETUP.md` — merge to `main`, then start the TestFlight workflow (`native_checks.py testflight`); Codemagic uploads to TestFlight
   - **Local Mac:** Xcode → Product → Archive → Distribute → App Store Connect
6. **TestFlight** → internal testing → submit for review

## 7. Google Play checklist

1. **Android Studio → Build → Generate Signed Bundle/APK** (AAB for Play)
2. Create keystore (store securely — required for all future updates)
3. **Play Console**
   - Create app, complete store listing
   - Data safety form (account data, photos if camera used)
   - Content rating questionnaire
   - Upload AAB to internal testing track
4. Deep link scheme patched in `AndroidManifest.xml` by configure script

## 8. Suggested release order

1. ✓ Capacitor shell + deep links (this PR)
2. Test auth (Google/Apple) on device simulators
3. Test the Google Play Billing Pro flow on Android with a license tester (see `mobile/REVENUECAT_SETUP.md` Part 7).
4. iOS Pro uses **RevenueCat / StoreKit**
5. TestFlight / Play internal test → production

## Bundle identifiers

| Platform | ID |
|----------|-----|
| iOS / Android | `com.northline.decanti` |
| URL scheme | `com.northline.decanti://` |

## Troubleshooting

| Problem | Fix |
|---------|-----|
| **Invalid API key** on Google sign-in | This is the **Supabase publishable key** baked into the app at build time — not your Google OAuth client. In Supabase → **Settings → API Keys**, copy the **publishable** key into `VITE_SUPABASE_ANON_KEY` in `.env.local` on your dev machine, then run `npm run cap:sync` and rebuild in Android Studio. |
| **Stuck on the Supabase or auth.decantiwine.com callback** on Android | Chrome’s sign-in tab does not open `com.northline.decanti://` by itself. Add `https://decantiwine.com/login-callback.html` to Supabase → Authentication → URL Configuration → Redirect URLs, confirm that page loads, then install a build that sends Android sign-in there. |
| Cloud sync disabled | Same as above — env vars must exist before `npm run build:mobile`. |
| Google redirect error | Add `com.northline.decanti://login-callback` to Supabase redirect URLs (Authentication → URL Configuration). |
