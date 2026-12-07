export type PurchasePath = 'store' | 'unavailable'

/**
 * Pro is sold only in the iOS and Android apps, through their store: StoreKit
 * on iOS and Google Play Billing on Android, both through RevenueCat. A build
 * without the RevenueCat key, or a browser, cannot buy.
 */
export function purchasePath(
  platform: 'ios' | 'android' | 'web',
  storeBillingConfigured: boolean,
): PurchasePath {
  if (platform === 'ios' || platform === 'android') {
    return storeBillingConfigured ? 'store' : 'unavailable'
  }
  return 'unavailable'
}
