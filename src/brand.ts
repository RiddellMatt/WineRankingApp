/** Product name and native identifiers — single source of truth for Decanti. */
export const APP_NAME = 'Decanti'
export const APP_NAME_PRO = 'Decanti Pro'
export const APP_TAGLINE = 'Every wine, remembered.'
export const APP_DESCRIPTION =
  "Rank, remember, and share every wine you've tried — with friends."
export const APP_ID = 'com.northline.decanti'
export const APP_SCHEME = 'com.northline.decanti'

/** Public site. Canonical, Open Graph, and the sitemap all use this origin. */
export const SITE_URL = 'https://decantiwine.com/'

/**
 * Public store listings. The listing URLs are filled in now; the pages only
 * publish one once its switch below is on, because a link to a listing that
 * isn't live yet is a dead end for visitors and hurts search results.
 * App Store: the Apple ID is APP_STORE_APPLE_ID in codemagic.yaml.
 * Google Play: the listing URL is fixed by the package name (APP_ID).
 */
export const APP_STORE_LISTING_URL = 'https://apps.apple.com/app/id6829230183'
export const PLAY_STORE_LISTING_URL = `https://play.google.com/store/apps/details?id=${APP_ID}`

/**
 * Launch-day switches. Turn one on the day that store's listing is live, then
 * copy the URL into data-app-store / data-play-store on the site pages
 * (scripts/site-pages.test.ts fails until they match), get the store's official
 * badge (scripts/store-badges.ts stops the site build without it) and redeploy the site.
 * Shared links lead to site pages, so no function is redeployed. Steps: docs/OWNER_TODO.md.
 */
export const APP_STORE_LIVE: boolean = false
export const PLAY_STORE_LIVE: boolean = false

/** What the pages publish: the listing once it is live, otherwise empty (buttons stay hidden). */
export const APP_STORE_URL = APP_STORE_LIVE ? APP_STORE_LISTING_URL : ''
export const PLAY_STORE_URL = PLAY_STORE_LIVE ? PLAY_STORE_LISTING_URL : ''

export const STORAGE_PREFIX = 'decanti'
export const LEGACY_STORAGE_PREFIX = 'cellar-rank'
export const LEGACY_WINE_STORAGE_KEY = 'wine-rank.wines.v1'
export const WINE_STORAGE_KEY = `${STORAGE_PREFIX}.wines.v1`
export const PRO_STORAGE_KEY = `${STORAGE_PREFIX}.pro.v1`
/** Whose Pro that is, and since when the account couldn't confirm it (`src/pro.ts`). */
export const PRO_PLAN_STORAGE_KEY = `${STORAGE_PREFIX}.pro-plan.v1`
export const LEGACY_PRO_STORAGE_KEY = 'wine-rank.pro.v1'
