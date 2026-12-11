import { SHOP_CONFIG } from '../config'

/** A bottle we can look up. Vintage may be a year or a menu-scan string. */
export type ShopTarget = {
  name: string
  winery?: string
  vintage?: number | string | null
}

/** Build-time shop settings. Pass `import.meta.env` or a plain object in tests. */
export type ShopEnv = {
  VITE_SHOP_RETAILER_NAME?: string
  VITE_SHOP_URL_TEMPLATE?: string
  VITE_SHOP_AFFILIATE_LINK?: string
  VITE_WINE_SEARCHER_AFFILIATE_ID?: string
}

/**
 * Where "Find a bottle" goes.
 * - Default: Wine-Searcher search, with an optional `?Xaff=` id.
 * - Retailer: a store's own search page, wrapped in that store's affiliate
 *   deep link, so the network's cookie covers the whole basket for its window.
 */
export type ShopDestination = {
  retailerName: string
  urlTemplate: string
  /** Network deep link with `{url}`, e.g. `https://network.example/click?id=1&url={url}`. */
  affiliateLink: string
  /** Wine-Searcher only: `?Xaff=` suffix. */
  affiliateSuffix: string
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Wine-Searcher credits affiliates with `?Xaff=`. Accept a bare id or a full
 * suffix (`?Xaff=abc` / `&Xaff=abc`) so a mistaken paste still works.
 */
export function normalizeAffiliateSuffix(raw: string | undefined | null): string {
  const value = raw?.trim() ?? ''
  if (!value) return ''
  if (value.startsWith('?') || value.startsWith('&')) {
    return value.startsWith('&') ? `?${value.slice(1)}` : value
  }
  return `?Xaff=${encodeURIComponent(value)}`
}

export function resolveShopDestination(env: ShopEnv): ShopDestination {
  const template = clean(env.VITE_SHOP_URL_TEMPLATE)
  const affiliateLink = clean(env.VITE_SHOP_AFFILIATE_LINK)
  const validTemplate = template.includes('{query}') ? template : ''
  const validLink = affiliateLink.includes('{url}') ? affiliateLink : ''

  if (validTemplate) {
    return {
      retailerName: clean(env.VITE_SHOP_RETAILER_NAME) || 'the shop',
      urlTemplate: validTemplate,
      affiliateLink: validLink,
      affiliateSuffix: '',
    }
  }

  return {
    retailerName: 'Wine-Searcher',
    urlTemplate: SHOP_CONFIG.urlTemplate,
    affiliateLink: validLink,
    affiliateSuffix: validLink
      ? ''
      : normalizeAffiliateSuffix(clean(env.VITE_WINE_SEARCHER_AFFILIATE_ID) || SHOP_CONFIG.affiliateSuffix),
  }
}

export function destinationIsAffiliate(dest: ShopDestination): boolean {
  return dest.affiliateLink !== '' || dest.affiliateSuffix !== ''
}

export function shopSearchText(target: ShopTarget): string {
  return [target.winery, target.name, target.vintage ?? ''].filter(Boolean).join(' ').trim()
}

function appendSuffix(base: string, suffix: string): string {
  if (!suffix) return base
  if (suffix.startsWith('?') && base.includes('?')) return `${base}&${suffix.slice(1)}`
  if (suffix.startsWith('&') && !base.includes('?')) return `${base}?${suffix.slice(1)}`
  return base + suffix
}

/** Kept for existing callers and tests: Wine-Searcher URL plus an optional suffix. */
export function buildShopUrl(target: ShopTarget, suffix: string): string {
  const query = encodeURIComponent(shopSearchText(target))
  return appendSuffix(SHOP_CONFIG.urlTemplate.replace('{query}', query), suffix)
}

export function buildDestinationUrl(target: ShopTarget, dest: ShopDestination): string {
  const query = encodeURIComponent(shopSearchText(target))
  const landing = appendSuffix(dest.urlTemplate.replace('{query}', query), dest.affiliateSuffix)
  if (!dest.affiliateLink) return landing
  return dest.affiliateLink.replace('{url}', encodeURIComponent(landing))
}

const activeDestination = resolveShopDestination((import.meta.env ?? {}) as ShopEnv)

export function shopDestination(): ShopDestination {
  return activeDestination
}

export function resolveAffiliateSuffix(): string {
  return activeDestination.affiliateSuffix
}

export function shopLinksAreAffiliate(): boolean {
  return destinationIsAffiliate(activeDestination)
}

export function shopRetailerName(): string {
  return activeDestination.retailerName
}

export function shopUrl(target: ShopTarget): string {
  return buildDestinationUrl(target, activeDestination)
}
