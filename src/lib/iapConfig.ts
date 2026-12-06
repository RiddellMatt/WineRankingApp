import { nativePlatform } from './platform'

export type StorePlatform = 'ios' | 'android'

/** RevenueCat entitlement identifier (Dashboard → Entitlements). */
export function revenueCatEntitlementId(): string {
  return (import.meta.env.VITE_REVENUECAT_ENTITLEMENT_ID as string | undefined)?.trim() || 'pro'
}

/** Public iOS SDK key (RevenueCat → Project → API keys → Apple). Safe in the client bundle. */
export function revenueCatIosApiKey(): string | undefined {
  const key = (import.meta.env.VITE_REVENUECAT_IOS_API_KEY as string | undefined)?.trim()
  return key || undefined
}

/** Public Android SDK key (RevenueCat → Project → API keys → Google Play). Safe in the client bundle. */
export function revenueCatAndroidApiKey(): string | undefined {
  const key = (import.meta.env.VITE_REVENUECAT_ANDROID_API_KEY as string | undefined)?.trim()
  return key || undefined
}

/** The store this native build buys through, or null on the web. */
export function storePlatform(): StorePlatform | null {
  const platform = nativePlatform()
  return platform === 'ios' || platform === 'android' ? platform : null
}

/** RevenueCat public key for the store this build runs on. */
export function revenueCatApiKey(): string | undefined {
  const store = storePlatform()
  if (store === 'ios') return revenueCatIosApiKey()
  if (store === 'android') return revenueCatAndroidApiKey()
  return undefined
}

/**
 * True when this native build sells Pro through the platform store
 * (StoreKit on iOS, Google Play Billing on Android) via RevenueCat.
 */
export function isStoreBillingConfigured(): boolean {
  return Boolean(revenueCatApiKey())
}

/** Monthly subscription product id (must match RevenueCat and the store listing). */
export function proMonthlyProductId(): string {
  const env =
    storePlatform() === 'android'
      ? import.meta.env.VITE_ANDROID_PRO_PRODUCT_ID
      : import.meta.env.VITE_IOS_PRO_PRODUCT_ID
  return (env as string | undefined)?.trim() || 'decanti_pro_monthly'
}

/** Yearly subscription product id (must match RevenueCat and the store listing). */
export function proAnnualProductId(): string {
  const env =
    storePlatform() === 'android'
      ? import.meta.env.VITE_ANDROID_PRO_ANNUAL_PRODUCT_ID
      : import.meta.env.VITE_IOS_PRO_ANNUAL_PRODUCT_ID
  return (env as string | undefined)?.trim() || 'decanti_pro_annual'
}

export function storeName(store: StorePlatform | null = storePlatform()): string {
  return store === 'android' ? 'Google Play' : 'App Store'
}

/** Apple subscription management (Settings deep link fallback). */
export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions'

/** Google Play subscription management for this app. */
export const GOOGLE_PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions?package=com.northline.decanti'

export function storeSubscriptionsUrl(store: StorePlatform | null = storePlatform()): string {
  return store === 'android' ? GOOGLE_PLAY_SUBSCRIPTIONS_URL : APPLE_SUBSCRIPTIONS_URL
}
