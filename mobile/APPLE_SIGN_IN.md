# Sign in with Apple — setup (Supabase + Apple Developer)

On **iOS**, Decanti uses **native Sign in with Apple**: Apple's own sheet (Face ID, no web page) returns an identity token, and the app signs in with `supabase.auth.signInWithIdToken` (or `linkIdentity` when a guest saves their account). The plugin is `DecantiAppleSignInPlugin` in `ios/App/App/DecantiBridgeViewController.swift`; the web side is `src/lib/appleSignIn.ts`.

On **Android** (and iOS builds without the plugin), Apple uses **Supabase Auth OAuth**, the same flow as Google: the app opens the system browser → Apple → Supabase → `com.northline.decanti://login-callback`.

If Supabase rejects the native token because the bundle ID isn't one of the Apple provider's client IDs (see section 2), the app falls back to the browser flow.

If the app shows **“Apple provider sign in not set up”** (or similar), the **Apple provider is disabled or incomplete in Supabase**, not missing app code.

---

## 1. Apple Developer

### 1A. App ID (native app)

1. [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) → **Identifiers** → **com.northline.decanti**.
2. Enable **Sign in with Apple** → **Save**.
3. Repository includes this in `ios/App/App/App.entitlements`; after enabling on the App ID, **regenerate iOS distribution profile** in Codemagic (or Xcode) so the capability is in the provisioning profile.

### 1B. Services ID (Supabase OAuth client)

1. **Identifiers** → **+** → **Services IDs**.
2. Description: e.g. `Decanti Auth`.
3. Identifier: e.g. `com.northline.decanti.auth` (use this as **Client ID** in Supabase).
4. Enable **Sign in with Apple** → **Configure**:
   - **Primary App ID:** `com.northline.decanti`
   - **Domains and Subdomains:** `YOUR_PROJECT_REF.supabase.co` (no `https://`)
   - **Return URLs:** `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`
5. **Save** → **Continue** → **Register**.

### 1C. Sign in with Apple key (.p8)

1. **Keys** → **+** → name e.g. `Decanti Supabase Apple`.
2. Enable **Sign in with Apple** → **Configure** → select primary App ID **com.northline.decanti**.
3. **Register** → **Download** the `.p8` (once only).
4. Note **Key ID** and your **Team ID** (Membership details).
5. Keep the `.p8` somewhere safe, outside the repo: you need it at every renewal of the secret (2A).

The same key signs the request that removes Decanti from someone's Apple Account when they delete their account: see section 2B.

---

## 2. Supabase Dashboard

**Authentication → Providers → Apple**

| Field | Value |
|--------|--------|
| Enable Apple provider | **On** |
| Client IDs | Your **Services ID** and the **bundle ID**, comma-separated, **Services ID first**: `com.northline.decanti.auth,com.northline.decanti`. Supabase uses the first one for the browser flow; the bundle ID is for native iOS tokens. |
| Secret Key (for OAuth) | A **generated client secret** (2A), not the contents of the `.p8` file |

The Team ID and Key ID aren't fields here: they go into the secret when you generate it.

### 2A. The client secret: renew it at least every 6 months

The browser flow (Android, and the iPhone fallback) sends Apple a client secret: a token (JWT) signed with the `.p8` key. Apple accepts an expiry of at most 6 months (15,777,000 seconds) ahead. After it expires, Continue with Apple in the browser fails. The native iPhone sheet doesn't use it.

**Current secret expires:** not recorded yet (#637).

To generate and renew it:

1. Open [Supabase's Apple guide](https://supabase.com/docs/guides/auth/social-login/auth-apple) in Firefox or a Chrome-based browser (its generator doesn't work in Safari).
2. In the secret generator on that page, enter your Team ID, Key ID, the Services ID and the `.p8` file (1C). If the file is lost, create a new key as in 1C.
3. Paste the result into **Secret Key (for OAuth)** and save. Don't put the secret or the `.p8` in the repo or a chat.
4. Test it: open `https://YOUR_PROJECT_REF.supabase.co/auth/v1/authorize?provider=apple` and sign in. An address containing `access_token=` means it works; `error=` means it doesn't. Don't copy or share that address.
5. Write the new expiry date on the line above, and set the next renewal for 5 months after you generated it.

Sources: [Supabase: Login with Apple](https://supabase.com/docs/guides/auth/social-login/auth-apple) and [Apple: Creating a client secret](https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret), read 2026-12-26.

**Authentication → URL Configuration**

Add to **Redirect URLs**:

```
com.northline.decanti://login-callback
```

**Site URL** stays `https://decantiwine.com/`. Sign-up confirmation emails land there, and the page tells people to open the app. Sign-in itself returns through the custom scheme above.

### 2B. Secrets for deleting an account (#615)

When someone with an Apple login deletes their account on iPhone, Apple's sheet confirms it and the `delete-account` function asks Apple to revoke Decanti's access. That needs three secrets, in **Supabase → Edge Functions → Secrets**. Never put them in the repo, the app or a chat.

| Secret | Value |
|--------|--------|
| `APPLE_SIWA_KEY_ID` | The Key ID of the Sign in with Apple key (1C) |
| `APPLE_SIWA_TEAM_ID` | Your Team ID |
| `APPLE_SIWA_KEY_P8` | The full text of that key's `.p8` file |

- If the `.p8` file is lost, create a new key as in 1C. The secret under Authentication → Providers keeps working until it expires, as long as the key that signed it isn't revoked.
- Don't use the push key (`APNS_KEY_P8`) unless Sign in with Apple is also enabled on it.
- Without the secrets, or if Apple refuses, the account is still deleted and the app says how to remove Decanti by hand. The reason is in the function's log ("Apple access not removed") and in PostHog error tracking (`step`: `apple_no_secrets`, `apple_client_secret`, `apple_exchange` or `apple_revoke`).

---

## 3. Database (first sign-in)

Run **section 5** in `supabase/run-in-sql-editor.sql` so OAuth display names (and avatars when available) seed `profiles`.

---

## 4. Rebuild iOS

After entitlements + Apple portal + Supabase:

1. Merge to `main`, then start the Codemagic **iOS TestFlight** workflow (ask Claude; it runs `scripts/codemagic/native_checks.py testflight`), or run `npm run cap:sync` locally. Pushes don't start builds.
2. Install new TestFlight build.
3. **Continue with Apple** should open Apple's sheet over the app (Face ID), not a web page.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Error before browser opens | Turn on Apple in Supabase; fill Client IDs (Services ID first) and the generated secret (2A) |
| Browser flow stopped working after months of working | The client secret has probably expired: renew it (2A) |
| `invalid_client` (browser flow) | The **Services ID** must be first in Client IDs, and the secret current and made for that Services ID (2A) |
| iOS shows Apple's sheet, then a web page | Supabase rejected the native token: add `com.northline.decanti` to the Apple provider's Client IDs |
| Redirect fails | Add `com.northline.decanti://login-callback` in Supabase Redirect URLs |
| Apple rejects domain | Services ID → domain = `xxx.supabase.co`, return URL = `https://xxx.supabase.co/auth/v1/callback` |
| After deleting an account, the app says Apple may still list Decanti | On Android, or after "Delete without it", that is expected. Otherwise check the three secrets in 2B and the function's log: `invalid_client` means the key, Key ID or Team ID is wrong |
| Works on web, not TestFlight | Same Supabase project; confirm new build has updated entitlements / profile |

---

## App Store

If you offer **Google** sign-in, Apple requires **Sign in with Apple** on iOS. Keep the Apple button on the auth screen (`AuthScreen.tsx`).