# Decanti

Rank, remember, and share every wine you've tried — with friends, a want-to-try list, and AI label and menu scanning.

An iOS and Android app built with React and Capacitor. **decantiwine.com** is the landing page that sends people to the App Store and Google Play; the app itself does not run on the web.

## Features

**Cellar and ratings**
- Log tasted wines with winery, vintage, type, varietal, region, place, glass or bottle price, tasting tags, notes, and photos
- Rate on a 5-star (half steps) or 10-point scale, chosen in settings
- Ranked cellar with sorting, filters, and search; a wishlist for bottles to try
- Taste profiles (Light↔Bold, Smooth↔Tannic, Dry↔Sweet, Soft↔Acidic, Gentle↔Fizzy) seeded from a per-varietal dataset (`src/tasteData.ts`)
- Food pairings by varietal (`src/pairings.ts`)
- A 60-second taste quiz at sign-up builds a starting taste profile (`src/lib/tasteQuiz.ts`). Menu scans and predicted scores use it until real ratings take over; it shows on your profile and can be retaken from Settings
- Compare bottles from the same night while rating; tag the friends you drank with

**AI scanning** (Gemini vision via Supabase Edge Functions)
- **Label scan** — photograph a label to prefill the wine form
- **Menu scan** — photograph a restaurant wine list; wines are ranked against your own ratings and taste (`src/menuMatch.ts`) with plain-English reasons
- **Shelf scan** — photograph a wine shop shelf; the same function reads each visible label and its shelf price (`mode: 'shelf'` in `scan-menu`) and the bottles are ranked like a menu. More photos of the same shelf join the results, and a missed bottle can be label-scanned on its own

**Social**
- Friends, activity feed with reactions, notifications and push notifications
- "Your friends rated this" on label and menu scans (`src/lib/friendRatings.ts`): the same wine from a friend's cellar (any vintage), else other wines from the same winery, else the same grape and region, labelled so it's clear how close the match is
- Friend cellars, public profiles, share cards and share links (`wine-share` function, `public/share.html`)
- Invite codes and referrals; blocking and reporting

**Progress**
- XP and levels, badges with tiers, monthly challenges, journeys, and a Wine Passport of regions

**Your year in wine** — a Wrapped-style recap of the year (tastings, favorite bottles, grapes, countries, the friend you drank with most, best find, your taste) as tap-through slides and a share card for Stories or a post (`src/lib/yearInWine.ts`). Free for everyone; the cellar shows a banner for it from December 1 to January 15, and the profile links to it all year

**Import from Vivino or CellarTracker** — bring a rated history in from a Vivino data export (the zip as emailed, or `full_wine_list.csv`), a CellarTracker CSV export, or any CSV or Excel spreadsheet of rated wines (`src/lib/importFile.ts`, `src/lib/wineImport.ts`). Columns are matched by title, or guessed from their contents when the titles are unfamiliar; if the guess is unsure the user picks the wine and rating columns. Ratings are converted to the 10-point scale (Vivino ×2, CellarTracker 100 points → (points − 50) ÷ 5), repeat tastings become pours, and wines already in the cellar are skipped. Free accounts get their best-rated wines up to the free limit; the rest stay on the device and upload when the account goes Pro. Opened from Settings and the empty cellar.

**Insights** (Pro) — usual score, sweet-spot price, best-value bottles, rating distribution, taste profile by type, region, and varietal

## Monetization

| | Free | Pro ($60/year or $6.99/month) |
|---|---|---|
| Tasted wines | 8 (enforced in the database) | Unlimited |
| Wishlist | 5 | Unlimited |
| AI scans (label, menu or shelf) | 5, lifetime, shared | — |
| Menu and shelf scans | from the 5 | 30 per month |
| Label scans | from the 5 | 30 per month |
| Insights, export | — | ✓ |
| Banner ads (native apps) | Yes | No |

- **Payments:** StoreKit on iOS and Google Play Billing on Android, both through RevenueCat (`sync-revenuecat-entitlement`, `revenuecat-webhook`). Pro is sold only in the apps; yearly has a 14-day free trial set up in each store, with a reminder push (`send-trial-reminders`).
- **Ads:** AdMob banners for free users on iOS and Android (`mobile/ADMOB_SETUP.md`)
- **Analytics:** PostHog product events and funnels, off until `VITE_POSTHOG_KEY` is set (`docs/ANALYTICS.md`)
- **Affiliate:** the shop button searches Wine-Searcher; set `VITE_WINE_SEARCHER_AFFILIATE_ID` once you have an agreement
- **Referrals:** an invited friend gets extra free AI scans; the referrer gets 30 days of Pro when that friend pays
- **Promo codes:** `redeem-pro` checks table `promo_codes` (per-code cap and expiry; see `docs/ARCHITECTURE.md`)

Limits and prices live in `src/config.ts` and `supabase/functions/_shared/scanQuota.ts`; keep the client and Edge Functions in step. Pro status is stored server-side and set only by the payment webhooks and sync functions.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, plain CSS
- **Native:** Capacitor 8 (`ios/`, `android/`), built in Codemagic (`codemagic.yaml`)
- **Backend:** Supabase — Postgres with row-level security, Auth (email, Google, Apple), Storage, and Edge Functions (Deno)
- **AI:** Google Gemini vision for scans; Tesseract.js for on-device OCR

## Project layout

```
src/
  App.tsx              app shell, tabs, and routing
  components/          screens and UI
  lib/                 data access (*Db.ts), business logic, native bridges
  context/AuthContext  Supabase session
  config.ts            plan limits, prices, shop link
  brand.ts             name, URLs, store listing links
supabase/
  migrations/          schema changes, applied in date order
  functions/           Edge Functions (scans, payments, push, sharing)
  schema.sql           reference schema
site/index.html        the decantiwine.com landing page (replaces index.html in the website build)
public/                static pages: guides (SEO), privacy, terms, share, delete-account, support
scripts/               tests, icon and splash generators, build helpers
mobile/                setup and release runbooks (AdMob, RevenueCat, push, Apple sign-in, stores)
```

## Getting started

```bash
npm install
node scripts/fetch-apple-sign-in-logo.mjs   # Apple's logo for the sign-in button: licensed, so not in this repo
cp .env.example .env.local   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (the publishable key)
npm run dev                  # the app in a browser, for development: http://localhost:5173
```

The browser build is for development only. Store purchases, Google/Apple sign-in, push, and the camera need a device or simulator (`npm run cap:sync`, then Xcode or Android Studio). Email sign-in works in the browser.

Without Apple's logo the Apple button says "LOGO MISSING" and `npm run build:mobile` and `npm run cap:sync` stop. The script needs only Node and curl. Apple licenses the files to Decanti's owner for this app only: don't commit them or pass them on.

`.env.example` documents every variable, including the Edge Function secrets (Gemini, RevenueCat, push) that are set in the Supabase dashboard, not in the client. `VITE_SUPABASE_ANON_KEY` keeps its old name but holds the publishable key (`sb_publishable_…`). The secret key (`sb_secret_…`) never goes in the app; Edge Functions get it from Supabase through `supabase/functions/_shared/keys.ts`.

## Scripts

```bash
npm run build                 # type-check and build the landing site (dist/)
npm run preview               # serve the landing site
npm run lint                  # oxlint
npm test                      # unit tests

npm run cap:sync              # build for mobile and sync into ios/ and android/
npm run cap:ios               # open Xcode
npm run cap:android           # open Android Studio
npm run icons:app             # regenerate app icons
npm run icons:splash          # regenerate splash screens
```

## Backend

```bash
supabase db push                         # apply migrations
supabase functions deploy <name>         # deploy an Edge Function
```

`supabase/run-in-sql-editor.sql` holds one-off SQL for the dashboard (for example, seeding OAuth profiles).

## Deployment

- **Website:** a push to `main` that changes the site runs the tests, builds the landing site, and publishes it to Cloudflare Pages (project `decanti-site`) at decantiwine.com (`.github/workflows/deploy.yml`). It needs one repository secret, `CLOUDFLARE_API_TOKEN`: **Account → Cloudflare Pages → Edit**.
- **Mobile:** Codemagic builds the native apps; see `mobile/CODEMAGIC_SETUP.md`, `mobile/STORE_RELEASE.md`, and `mobile/RELEASE_CHECKLIST.md`.
- **Store links:** once the listings are live, set `APP_STORE_URL` and `PLAY_STORE_URL` in `src/brand.ts` and the `data-app-store` / `data-play-store` attributes on the site pages (`npm test` checks they match). The landing page, guides, and share pages then show the store buttons instead of "Coming soon", and the iOS Smart App Banner turns on.
