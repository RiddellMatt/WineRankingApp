# Decanti

Rank, remember, and share every wine you've tried — with friends, a want-to-try list, and AI label and menu scanning.

**Live:** https://decantiwine.com/ · Web (PWA), iOS, and Android from one React codebase.

## Features

**Cellar and ratings**
- Log tasted wines with winery, vintage, type, varietal, region, place, glass or bottle price, tasting tags, notes, and photos
- Rate on a 5-star (half steps) or 10-point scale, chosen in settings
- Ranked cellar with sorting, filters, and search; a wishlist for bottles to try
- Taste profiles (Light↔Bold, Smooth↔Tannic, Dry↔Sweet, Soft↔Acidic, Gentle↔Fizzy) seeded from a per-varietal dataset (`src/tasteData.ts`)
- Food pairings by varietal (`src/pairings.ts`)
- Compare bottles from the same night while rating; tag the friends you drank with

**AI scanning** (Gemini vision via Supabase Edge Functions)
- **Label scan** — photograph a label to prefill the wine form
- **Menu scan** — photograph a restaurant wine list; wines are ranked against your own ratings and taste (`src/menuMatch.ts`) with plain-English reasons

**Social**
- Friends, activity feed with reactions, notifications and push notifications
- Friend cellars, public profiles, share cards and share links (`wine-share` function, `public/share.html`)
- Invite codes and referrals; blocking and reporting

**Progress**
- XP and levels, badges with tiers, monthly challenges, journeys, and a Wine Passport of regions

**Insights** (Pro) — usual score, sweet-spot price, best-value bottles, rating distribution, taste profile by type, region, and varietal

## Monetization

| | Free | Pro ($60/year or $6.99/month) |
|---|---|---|
| Tasted wines | 8 (enforced in the database) | Unlimited |
| Wishlist | 5 | Unlimited |
| Menu scans | 2, lifetime | 30 per month |
| Label scans | — | 30 per month |
| Insights, export | — | ✓ |
| Banner ads (native apps) | Yes | No |

- **Web payments (website only):** Stripe Checkout and Billing Portal (`create-pro-checkout`, `create-billing-portal`, `stripe-webhook`)
- **iOS and Android payments:** StoreKit and Google Play Billing through RevenueCat (`sync-revenuecat-entitlement`, `revenuecat-webhook`). Native apps never open Stripe.
- **Ads:** AdMob banners for free users on iOS and Android (`mobile/ADMOB_SETUP.md`)
- **Analytics:** PostHog product events and funnels, off until `VITE_POSTHOG_KEY` is set (`docs/ANALYTICS.md`)
- **Affiliate:** the shop button searches Wine-Searcher; set `VITE_WINE_SEARCHER_AFFILIATE_ID` once you have an agreement
- **Referrals:** an invited friend gets extra menu scans; the referrer gets 30 days of Pro when that friend pays
- **Promo codes:** `redeem-pro` checks `PRO_UNLOCK_CODES`

Limits and prices live in `src/config.ts` and `supabase/functions/_shared/scanQuota.ts`; keep the client and Edge Functions in step. Pro status is stored server-side and set only by the payment webhooks and sync functions.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, plain CSS, `vite-plugin-pwa`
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
public/                static pages: guides (SEO), privacy, terms, share
scripts/               tests, icon and splash generators, build helpers
mobile/                setup and release runbooks (AdMob, RevenueCat, push, Apple sign-in, stores)
```

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:5173
```

`.env.example` documents every variable, including the Edge Function secrets (Gemini, Stripe, RevenueCat) that are set in the Supabase dashboard, not in the client.

## Scripts

```bash
npm run build                 # type-check and build the web app (dist/)
npm run lint                  # oxlint
node --test scripts/*.test.*  # unit tests (Node's built-in runner)
npm run preview               # serve the production build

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

`supabase/run-in-sql-editor.sql` holds one-off SQL for the dashboard (for example, seeding OAuth profiles). The Stripe webhook URL is `https://<project-ref>.supabase.co/functions/v1/stripe-webhook`.

## Deployment

- **Web:** every push to `main` builds and publishes to GitHub Pages at decantiwine.com (`.github/workflows/deploy.yml`). Repository secrets: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_WINE_SEARCHER_AFFILIATE_ID`, `VITE_POSTHOG_KEY`.
- **Mobile:** Codemagic builds the native apps; see `mobile/CODEMAGIC_SETUP.md`, `mobile/STORE_RELEASE.md`, and `mobile/RELEASE_CHECKLIST.md`. Fill in `APP_STORE_URL` and `PLAY_STORE_URL` in `src/brand.ts` once the listings are live so share pages show the store buttons.
