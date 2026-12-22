/**
 * A stand-in for src/lib/revenueCat.ts, only in a harness build asked for with
 * `openApp({ store: true })`. The store says yes; linking it to the account fails,
 * so the fake backend keeps saying what it said.
 */
export const isStoreBillingConfigured = () => true
export const reconcileProWithSupabase = async () => false
export const restoreDecantiPro = async () => ({ restored: true, syncNote: 'Pro is restored on this phone.' })
export const purchaseDecantiPro = async () => ({ status: 'purchased' as const, syncNote: 'Pro is active on this phone.' })
export const loadDecantiProSubscriptionPreview = async () => ({
  annualPriceLabel: null,
  monthlyPriceLabel: null,
  annualPrice: null,
  monthlyPrice: null,
  setupHint: null,
})
export const openStoreSubscriptionManagement = async () => {}
export const syncRevenueCatUser = async () => {}
