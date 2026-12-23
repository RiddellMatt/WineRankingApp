# Decanti architecture map

Where things live, so a change starts in the right file. Keep it short: update a line when you move something, not a section per feature.

## Stack

React + Vite web app in a Capacitor shell (iOS first, Android second). Supabase for auth, Postgres and edge functions. RevenueCat for in-app purchases, PostHog for analytics and errors, Gemini for AI scans. `site/` is the landing page only.

## Folders

| Path | What's there |
|---|---|
| `src/App.tsx` | The app shell: views, tab bar, pushed pages and most sheets. Large; search it rather than read it. |
| `src/index.css` | All styles. Design tokens at the top (see `DESIGN.md`). Large; search by class name. |
| `src/components/` | Screens, sheets and shared controls (`CloseButton`, `BackButton`, the cellar list and filter bar). |
| `src/lib/` | Logic and data access. `*Db.ts` files talk to Supabase tables. |
| `src/context/AuthContext.tsx` | The only React context: session, sign-in, guests. |
| `src/config.ts` | Free limits, prices, scan quotas. |
| `supabase/migrations/` | Schema history; the newest file wins for a function or trigger. |
| `supabase/functions/` | Edge functions (below), shared code in `_shared/`. |
| `docs/OWNER_TODO.md` | The user's running to-do list of things only they can do (see `CLAUDE.md`). |
| `scripts/` | Tests (`*.test.ts`) and build tools (icons, AdMob patches, deep links). `scripts/harness/` renders the app with a fake backend for UI checks (`docs/RENDER_HARNESS.md`). `fetch-apple-sign-in-logo.mjs` gets Apple's licensed logo, which is never committed; the app can't be built into `dist/` without it. `store-badges.ts` puts the official store badges on the website once a store's switch is on; they are never committed either, and the site can't be built without them then. |
| `ios/App`, `android/` | Native projects. App-local iOS code is in `ios/App/App/`, with the app's privacy manifest (`PrivacyInfo.xcprivacy`; keep it matching the App Privacy answers in `docs/LAUNCH_READINESS.md`). |
| `mobile/` | Setup guides: Apple sign-in, RevenueCat, AdMob, push, Codemagic, releases, raising the minimum version. |
| `.claude/skills/` | Project skills: `reel-review` (reels vs Decanti), `reddit-scout` (Reddit pain points into feature and app ideas; reports in `docs/reddit-scout/`). |
| `public/` | Static pages: privacy, terms, support, delete-account, share, guides, the 404 page, login and password-reset callbacks. `site.css` styles them and `site/index.html`, always dark, with the Red theme's tokens. The two callbacks carry their own inline copy, because their redirect stops a linked stylesheet from loading. `scripts/site-render.test.ts` opens every page in Chromium where Playwright is installed. `og-image.png` is the link-preview card, rendered from `scripts/og-card.html` by `scripts/generate-og-image.mjs`; `favicon.ico` and `icons/` come from `scripts/generate-app-icons.mjs` (the 16px favicon from `resources/app-icons/favicon-16.svg`). |

## App shell

- No router. `App.tsx` holds `view: 'cellar' | 'scan' | 'insights' | 'friends' | 'more' | 'profile'` and renders one of: the cellar list (inline), `ScanHub` (Add), `Insights` or `StatsTeaser` (Stats), `FriendsPanel` or `FriendCellarView` (Social), `ProfileScreen` (More).
- Pushed pages are state in `App.tsx` (settings sections, a friend's cellar), animated by `lib/navMotion.ts`: View Transitions where the WebView has them (iOS 18+, CSS at the end of `index.css`), Web Animations otherwise. Swipe-back follows the finger (`startPageDrag`, wired through `BackButton`'s `dragTarget`), and a wine card grows into its detail sheet (`startGrowTransition`). Each tab keeps its scroll position (`selectTab`).
- Sheets are rendered from `App.tsx` (WineForm, ProPaywallSheet, share, import, rank reveal, taste quiz). Drag-to-close is `lib/useSheetDismiss.ts`.
- On iOS the tab bar is native (`lib/nativeTabBar.ts`, `@capawesome/capacitor-tab-bar`); on the web it's HTML in `App.tsx`.

## Data

- Supabase tables and their client files:
  - `wines`: `wineDb.ts`
  - `profiles`: `profileDb.ts`. The app can read only the columns granted in `20261213_security_audit_fixes.sql`: grant a new column there before the app selects it.
    - `avatar_url` must be null or the owner's own file in the public `avatars` bucket (`https://<prod ref>.supabase.co/storage/v1/object/public/avatars/<id>/avatar.<ext>?v=<digits>`), enforced by the `profiles_avatar_url_own_storage` CHECK (`20261222_profiles_avatar_url_own_storage.sql`, #366). `uploadAvatar` in `profileDb.ts` writes that shape, always as `avatar.jpg`: it re-encodes the photo (512px JPEG, no EXIF) and then removes the user's older avatar files (#407); `scripts/profiles-avatar-url.test.ts` keeps the two in step. The project ref is pinned, so uploads fail on a database with another ref.
    - `signup_event_sent_at` marks the account's one `signed_up` as sent. Only `claim_signup_event()` sets it (`20261224_signup_event_claim.sql`, #396); `private.protect_profile_entitlements` stops a profile update changing it, and the app never reads it. `identifyUser` in `lib/analytics.ts` calls the claim; `scripts/signup-event-claim.test.ts` keeps the migration in step.
  - `friendships`: `friendsDb.ts`
  - `activity_events` and reactions: `activityEventsDb.ts`, `activityReactions.ts`. `guard_activity_event` rebuilds each event from server badge and journey catalogs (`20261213_security_audit_fixes.sql`), kept in step by `scripts/activity-event-guard.test.ts`.
  - `notifications`: `notificationsDb.ts`
  - `user_badge_tiers`, `user_journey_completions`: `badgeDb.ts`, `journeyDb.ts`
  - `user_blocks`, `user_reports`: `blocksDb.ts`, `reportsDb.ts`
  - `pro_trials`: `trialDb.ts`
  - `wine_shares`: `wineShare.ts`. The card is drawn on a canvas in `shareWineCard.ts` (the year recap's in `yearInWineCard.ts`), after `shareCardAssets.ts` has loaded its wordmark and fonts. The card goes to the public `share-cards` bucket: PNG only, 5 MB at most (`20261225_share_cards_bucket_limits.sql`).
  - Scan usage and corrections are written by edge functions.
- New users get a `profiles` row from an `auth.users` trigger (`handle_new_user`); `sync_profile_from_auth_user` keeps email and placeholder names in step. Latest for both: `20261222_profiles_avatar_url_own_storage.sql`, which stopped them copying a Google `picture` or metadata `avatar_url` into the profile (new profiles start with initials).
- Local storage: `src/storage.ts` (`decanti.wines.v1`), keys in `src/brand.ts`. Without Supabase config the app runs on local storage only. Native sessions are kept in Capacitor Preferences (`lib/capacitorAuthStorage.ts`).
- Signed in, `lib/cellarSync.ts` keeps a copy of the account's cellar on the phone and a queue of saves and removals that didn't reach the server. `lib/useAccountCellar.ts` loads the cellar for whoever is signed in, shows the queue on top, falls back to the copy when the load fails, and saves the copy only once that account's cellar has arrived (#429). `App.tsx` sends the queue on launch, reconnect and resume. A load asks for the progress reset, sends the queue, then fetches; back from being away, everything else (profile, friends, progress) waits for it (`catchingUp`, 10 seconds at most). A load nobody answers shows the copy after 3 seconds, and says the account is out of reach after 10; a queue that is stuck on its way holds the cellar up for 2 seconds at most. Each account's queue is sent on its own, and only under that account's sign-in: the gate in `lib/accountGate.ts` refuses a write whose owner isn't the token's. A 5xx, a 429 or a dropped request, the photo store's included, keeps the change queued; a plain 500 also lets the ones behind it go (#452).

## Auth

- **The saved account opens without a connection** (#452). `AuthContext` waits 2.5 seconds for the saved session to be renewed (not at all when the phone is offline), then opens the account anyway: `user` is built from the saved session (id, guest flag, email, display name, nothing else) and `away` is `offline`, `unreachable`, or `connecting` while a renewal is only slow (locked like the others, nothing said for up to 6 seconds more). An account whose token is still good is locked only when the connection check and a request of its own both fail, and any request that gets through lifts the lock. It shows that account's saved copy and queue. The same happens when the token of an open app runs out. While away the app looks for the account every 5 seconds in front, on `online` and on "Try again"; the welcome screen shows only with nobody saved, or once the server calls the session dead.
- **While away nothing is sent for the account.** `lib/accountGate.ts` wraps the Supabase client's `fetch` and refuses any table, photo, function or `/auth/v1/user` request without the account's own unexpired token, as if the connection had failed, because supabase-js falls back to the public key when a renewal fails. On top of that `App.tsx` starts nothing while `accountOnline` is false, changes go straight to the queue, and `lib/accountAway.ts` (`refuseWithoutConnection`) answers what only the server can do with "Connect to the internet to do this."
- **A session the server ended:** `accountEnded` leaves the app open until no sheet is, then `lib/endedAccount.ts` gives the welcome screen its words, after a relaunch too. A guest's saved and unsent wines go to `lib/guestCarryOver.ts` for the next account; a signed-in person's queue waits for that account alone.
- `AuthContext.tsx`: email and password, Google and Apple, and guests (`signInAnonymously`; `isGuest` is `user.is_anonymous`).
- Before "Try it first", Apple or Google sends anything, `lib/authWayIn.ts` checks the connection afresh on each tap, puts back an account still saved on the phone (never replacing one the server hasn't called dead), and lets one tap through at a time (#428). Without a connection it returns a notice, which `AuthScreen` shows and clears by itself (`watchConnection`). Only a missing or placeholder API key blocks the ways in for good; a refused key is named, and the next tap checks again.
- The email forms on the welcome screen (sign in, sign up, reset, reset code) go through `byEmail` in `AuthContext`: with an account saved on the phone they put it back first and send nothing unless the server calls it dead; with none they send at once (#452). Once two renewals have failed a minute apart with the server answering (`wontRenew` in `savedSession.ts`), the cellar's offline line offers "Use another account" (`leaveSavedAccount`), and so does `AuthScreen` if a saved session turns up while it is open. It asks, sends one more renewal and keeps the account if that works, and otherwise signs out on this phone only. Wines kept for "Bring your wines with you?" stay: for that account when it was a signed-in one, for whoever comes next when it was a guest, whose own saved wines are the only ones dropped.
- `lib/savedSession.ts` (wired up in `lib/supabase.ts`) reads the session saved on the phone without waiting for auth-js. Its fetch lets auth-js delete that session only when the server's error code says it is dead. It also makes the retries of a failed renewal itself, one at a time, so that signing out or the connection returning ends the wait; a renewal nobody answers is dropped after a minute. `reopenSavedAccount` in `lib/supabase.ts` makes auth-js ask again after reconnecting, or 15 seconds after a failure, instead of repeating it for a minute. `account` says whose it is. Its `end` is the sign-out: the session leaves the phone at once, connection or not, a refresh already on its way can't bring it back, and the server is told in the background.
- Google, and Apple on Android: a browser flow in `lib/mobileOAuth.ts` that returns through `com.northline.decanti://login-callback`. Closing the browser without a redirect sends `OAUTH_CANCEL_EVENT` 0.9s later, with or without a session or a connection, and `AuthScreen` is ready again without a message; a redirect that comes after that still signs in (#458).
- Apple on iOS: native sheet, `lib/appleSignIn.ts` plus `DecantiAppleSignInPlugin` in `ios/App/App/DecantiBridgeViewController.swift`. Setup in `mobile/APPLE_SIGN_IN.md`.
- Password reset: the email carries a 6-digit code, typed in `AuthScreen` (`ResetCodeField`, `verifyResetCode`), and a link handled by `lib/passwordRecovery.ts`, which is not used up when the phone is offline, and which first keeps a saved guest's wines. Both end on `NewPasswordScreen`.
- Saving a guest links the new login to the same user id (`linkIdentity`); `lib/guestCarryOver.ts` brings a guest's wines into another account: offered to the first one that loads, on every launch until it answers.

## Pro and purchases

- Limits and prices: `src/config.ts`.
- Who is Pro: `src/pro.ts`. Signed in, the profile's `is_pro` or an unexpired `pro_until` decides, and `applyProfilePlan` saves the answer on the phone with its account (`decanti.pro.v1`, `decanti.pro-plan.v1`). A profile that can't be read is "unknown", never "free": the saved plan then stands, for that account only: paid Pro for `PRO_TRUST_DAYS` (7) from the first app open that couldn't read the profile (`noteUnconfirmedOpen`, also for an open with the account away, when no read is sent; later ones don't restart it, a load clears it, and so does a purchase, restore or code in `saveUnlockedPro`), invites until `pro_until`. A phone clock set back more than a day isn't trusted, and `PRO_TRUST_OPENS` (140) ends it if the clock is held still. `App.tsx` loads the profile again when the connection or the app comes back, or on "Try again". A launch reads the profile up to three times: an answer of Pro is used as soon as it comes, even if the load has been started over since, while free waits for the end of the load, after the store check (#475). `createProfileOrder` drops an answer older than a later read or an unlock, and after a store purchase or restore keeps Pro on until a read says paid or the app restarts (#462).
- Buying: only in the native apps (`lib/purchasePath.ts`). `lib/revenueCat.ts` buys and restores; `components/useProCheckout.ts` is shared by the paywall and subscription settings; `revenuecat-webhook` grants or revokes Pro on the server.
- Paywall: `components/ProPaywallSheet.tsx`, copy per moment in `lib/paywallCopy.ts`. Trials: `lib/proTrial.ts`, `pro_trials`, `send-trial-reminders`.

## AI scans

- Menu and shelf: `lib/menuScanApi.ts` → `scan-menu`; UI `components/MenuScan.tsx`, `ScanHub.tsx`; matching in `src/menuMatch.ts`. "In your cellar" on a result is decided by `lib/sameBottle.ts` (producer and name must agree, never a grape or place alone) and carried on the match: the card's reason, score, predicted score and button all read that one bottle (`cellarWine`), with the word lists in `lib/wineWords.ts` that `findCellarDuplicate` and `predictScore` share. A failed scan shows `ScanFailedCard`; what it says and offers is decided in `lib/scanFailure.ts`. Offline or network failures (menu and label) offer "Use basic scan" on the same photo (#334); whether that uses a free scan is `BASIC_FALLBACK_USES_FREE_SCAN` there.
- Free and guest scans across all accounts are capped per day (`FREE_SCAN_DAILY_CAP`, `_shared/scanPreflight.ts`).
- Label: `lib/labelScanApi.ts` → `scan-label`.
- Scan photos go through the private `ai-scan-uploads` bucket. Both functions delete the caller's photo in a `finally`, on every exit once they know who's calling (`_shared/scanImage.ts`); `clean-scan-uploads` deletes anything older than 24 hours, once a day.
- Both use Gemini through `supabase/functions/_shared/geminiVision.ts`. Monthly quotas are in `config.ts` and must match `_shared/scanQuota.ts`.
- Basic scan (free fallback, no AI): on-device Tesseract in `src/scanner.ts`. The worker, cores and English data ship with the app under `ocr/` (`src/ocrAssets.ts`, copied by the `decanti-ocr-assets` plugin in `vite.config.ts`), so it works offline and calls no CDN. No bundled file may end in `.gz`: the Android build unzips and renames those, so the English data ships gzipped as `eng.traineddata`.

## Edge functions

`scan-menu`, `scan-label`, `log-scan-correction` (AI scans) · `redeem-pro`, `revenuecat-webhook`, `sync-revenuecat-entitlement` (Pro) · `register-push-token` (an install secret guards token takeovers, `_shared/pushTokenClaim.ts`; it also stores the phone's time zone), `dispatch-notification-push`, `send-trial-reminders`, `send-dinner-nudges` (push; the last two run from cron) · `clean-scan-uploads` (daily cron, same `PUSH_DISPATCH_SECRET` header; leftover scan photos) · `top-list` (shared top-10 pages, table `top_list_shares`) · `wine-share` (share pages) · `delete-account`.

Failures go to PostHog error tracking through `captureServerError` (`_shared/posthog.ts`, payload in `_shared/serverError.ts`). `redeem-pro` caps wrong codes per account per day (`_shared/redeemLimit.ts`, table `pro_code_attempts`). Promo codes live in table `promo_codes` (cap, expiry, on/off), with one redemption per account in `promo_code_redemptions`; `redeem-pro` calls `redeem_promo_code`, which holds a row lock so parallel redemptions can't pass the cap (`_shared/promoCode.ts` maps the outcomes).

## Native vs web

- `lib/platform.ts`: `isNativeApp()`, `nativePlatform()`.
- Native only: purchases, push, local "How was it?" reminders (`lib/howWasIt.ts`), AdMob banners (off for Pro), haptics, native tab bar, native Apple sign-in, app icon (`lib/appIcon.ts`; the plugin calls and Android's launch-time check in `lib/nativeAppIcon.ts`), in-app review, the Siri shortcut (`ios/App/App/DecantiShortcuts.swift`, opens `com.northline.decanti://scan`). The home-screen widget's code is in `ios/DecantiWidget/`, not yet in the project (`mobile/WIDGET_SETUP.md`).
- Launch: the iOS launch screen (`LaunchScreen.storyboard`) and the Android splash (`values*/splash.xml`, `styles.xml`) follow the phone's light or dark setting; `AppLaunchOverlay` then draws the same wordmark at the same size in the chosen theme, and `lib/nativeSplash.ts` times the handoff. Assets: `scripts/generate-splash.mjs`. `scripts/harness/launch.mjs` compares the two (#481).
- Theme on native: `updateNativeChrome` in `lib/themes.ts` sets the status bar, pins iOS light or dark mode for an explicit White or Red choice (`DecantiAppearancePlugin` in `DecantiBridgeViewController.swift`) and retints the tab bar (`setNativeTabBarTheme`).
- Too old to keep working (#454): `lib/minVersion.ts` compares the installed build with `public/app-version.json` on our site and `components/UpdateGate.tsx`, in its own React root beside the app's, covers everything with "Time to update". It never blocks when the answer is unclear. Raising the minimum: `mobile/MINIMUM_VERSION.md`.
- Builds: Codemagic (`codemagic.yaml`). `ios-testflight` and `android-play-internal` have no trigger: they start only by hand, through `scripts/codemagic/native_checks.py testflight|play` (rules in `CLAUDE.md`, "App builds"). `ios-sim-screens` and `android-emu-screens` are manual only: a simulator or emulator build in screenshot mode (`src/lib/screenshotMode.ts`, `scripts/sim-screenshots.sh`, `scripts/emu-screenshots.sh`) that saves screenshots as artifacts, including the on-device OCR check (`src/screenshot/`, `src/lib/ocrCheck.ts`); `scripts/codemagic/native_checks.py` starts them and fetches results. A trial of agent-driven simulator testing runs from a separate testers repo on GitHub's runners, not Codemagic (`docs/team/agent-testers/README.md`, `scripts/agent-testers/build-ios.sh`). `asc-ops` is manual only: it runs App Store Connect API requests for Claude (`scripts/asc/`, rules in `CLAUDE.md`). Locally: `npm run cap:sync`.

## Analytics and tests

- `lib/analytics.ts`: PostHog events and `captureError`. Event list in `docs/ANALYTICS.md`. `signed_up` is decided by the server claim above, not the phone's clock. Test accounts (`testdecanti…@gmail.com`) get `$internal_or_test_user` in the identify call (#397).
- **The app runs from iOS 15.0** (#519), but Vite's default build targets iOS 16.4 and doesn't rewrite everything newer. `scripts/ios15-bundle.test.ts` builds the mobile app, parses every script in it and fails on what iOS 15.0 lacks (its list, not a full audit): lookbehind in a regular expression stops the whole app from opening. `index.html` fills in `Object.hasOwn` and `crypto.randomUUID` before any app code.
- `npm test` runs `scripts/*.test.*` with `node:test`; tests load app modules through Vite's `ssrLoadModule` (see `scripts/apple-sign-in.test.ts`).
