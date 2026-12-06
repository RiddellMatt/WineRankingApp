export type PurchasePath = 'store' | 'unavailable' | 'external'

/**
 * Native apps sell Pro only through their store: StoreKit on iOS and Google
 * Play Billing on Android, both through RevenueCat. A native build without
 * the RevenueCat key must not open Stripe or any other external checkout.
 * Only the website uses Stripe.
 */
export function purchasePath(
  platform: 'ios' | 'android' | 'web',
  storeBillingConfigured: boolean,
): PurchasePath {
  if (platform === 'ios' || platform === 'android') {
    return storeBillingConfigured ? 'store' : 'unavailable'
  }
  return 'external'
}
