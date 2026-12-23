/**
 * A stand-in for src/lib/revenueCat.ts, only in a harness build asked for with
 * `openApp({ store: true })`. The store says yes; linking it to the account fails,
 * so the fake backend keeps saying what it said. The launch's store check can't be
 * asked, unless a check gives the page a `harnessReconcile` that answers `confirmed`
 * (or true), `unconfirmed` or `inactive`, as `askStoreForPro` does.
 */
type Answer = 'confirmed' | 'unconfirmed' | 'inactive' | 'unknown'
export const isStoreBillingConfigured = () => true
export const askStoreForPro = async (): Promise<Answer> => {
  const answer = await (globalThis as { harnessReconcile?: () => Promise<Answer | boolean> }).harnessReconcile?.()
  if (answer === true) return 'confirmed'
  return answer || 'unknown'
}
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
