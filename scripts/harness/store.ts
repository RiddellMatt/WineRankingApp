/**
 * A stand-in for src/lib/revenueCat.ts, only in a harness build asked for with
 * `openApp({ store: true })`. The store says yes; linking it to the account fails,
 * so the fake backend keeps saying what it said. The launch's store check can't be
 * asked, unless a check gives the page a `harnessReconcile` that answers `confirmed`
 * (or true), `unconfirmed` or `inactive`, as `askStoreForPro` does.
 *
 * `window.harnessStoreHold = true` keeps a purchase or restore waiting, as while
 * Apple's sheet is up, until `window.harnessStoreEnd()`, or `(message)` to fail it.
 * `window.harnessStoreCalls` lists every purchase and restore since the page loaded.
 */
type Answer = 'confirmed' | 'unconfirmed' | 'inactive' | 'unknown'
export const isStoreBillingConfigured = () => true
export const askStoreForPro = async (): Promise<Answer> => {
  const answer = await (globalThis as { harnessReconcile?: () => Promise<Answer | boolean> }).harnessReconcile?.()
  if (answer === true) return 'confirmed'
  return answer || 'unknown'
}
const page = globalThis as { harnessStoreHold?: boolean; harnessStoreEnd?: (failure?: string) => void; harnessStoreCalls?: string[] }
const held = () => new Promise<void>((resolve, reject) => {
  if (!page.harnessStoreHold) resolve()
  else page.harnessStoreEnd = (failure) => (failure ? reject(new Error(failure)) : resolve())
})
export const restoreDecantiPro = async () => {
  ;(page.harnessStoreCalls ??= []).push('restore')
  await held()
  return { restored: true, syncNote: "Pro is restored on this phone. We couldn't link it to your account yet. See More > Subscription." }
}
export const purchaseDecantiPro = async () => {
  ;(page.harnessStoreCalls ??= []).push('purchase')
  await held()
  return { status: 'purchased' as const, syncNote: "Decanti Pro is active on this phone. We couldn't link it to your account yet. See More > Subscription." }
}
export const loadDecantiProSubscriptionPreview = async () => ({
  annualPriceLabel: null,
  monthlyPriceLabel: null,
  annualPrice: null,
  monthlyPrice: null,
  setupHint: null,
})
export const openStoreSubscriptionManagement = async () => {}
export const syncRevenueCatUser = async () => {}
