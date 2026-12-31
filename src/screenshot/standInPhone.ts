import { Capacitor } from '@capacitor/core'
import { logEvidence } from '../lib/screenshotEvidence'
import { TEST_SERVER_KEY } from '../lib/testServer'

/**
 * What a simulator can't be: a phone with no connection, and one with a store.
 * Only in a build with the stand-in server (src/lib/testServer.ts, #648), and only
 * to check LAYOUT. Neither says anything about what a real phone or store does.
 */

const ASK_MS = 300

/**
 * The start screen `welcome-offline` only: the app believes the phone has no
 * connection for as long as the server's mode is `offline`. A page can't switch
 * the phone's own `navigator.onLine`, so this puts another in front of it and sends
 * the event a phone would. Settles once the server has said how it starts.
 */
export async function pretendConnection({ url }: { url: string }): Promise<void> {
  let online = true
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  const look = async () => {
    try {
      const said = (await (await fetch(`${url}/stand-in/phone`, { cache: 'no-store' })).json()) as { online: boolean }
      if (said.online === online) return
      online = said.online
      void logEvidence(`DECANTI_PHONE pretends to be ${online ? 'online' : 'offline'}`)
      window.dispatchEvent(new Event(online ? 'online' : 'offline'))
    } catch {
      // The flow's next step fails without its evidence.
    }
  }
  await look()
  const again = () => void look().finally(() => window.setTimeout(again, ASK_MS))
  window.setTimeout(again, ASK_MS)
}

/** scripts/stand-in-bundle.sh builds it in, for a flow with `# store: yes`. Not a real key: RevenueCat never sees it. */
const STORE_KEY = `appl_${TEST_SERVER_KEY.split('_').pop()}`

const plan = (identifier: string, packageType: string, price: number, month: string, trial: boolean) => ({
  identifier: `$rc_${packageType.toLowerCase()}`, packageType,
  product: { identifier, price, priceString: `$${price}`, pricePerMonthString: month, introPrice: trial ? { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 14 } : null },
})
const ANNUAL = plan('decanti_pro_annual', 'ANNUAL', 59.99, '$5.00', true)
const MONTHLY = plan('decanti_pro_monthly', 'MONTHLY', 6.99, '$6.99', false)
const nobody = { customerInfo: { entitlements: { active: {}, verification: 'VERIFIED' }, managementURL: null } }

/** RevenueCat's answers for somebody who has never subscribed and can start the trial. Nothing can be bought. */
const STORE: Record<string, unknown> = {
  isAnonymous: { isAnonymous: false },
  logIn: { ...nobody, created: false },
  getCustomerInfo: nobody,
  restorePurchases: nobody,
  getOfferings: { all: {}, current: { identifier: 'default', annual: ANNUAL, monthly: MONTHLY, availablePackages: [ANNUAL, MONTHLY] } },
  getProducts: { products: [ANNUAL.product, MONTHLY.product] },
  // 2 is INTRO_ELIGIBILITY_STATUS_ELIGIBLE.
  checkTrialOrIntroductoryPriceEligibility: { [ANNUAL.product.identifier]: { status: 2, description: 'eligible' } },
}

/** Answers for the store, in place of the RevenueCat plugin. The Pro sheet, its prices' room and its code are the app's own. */
export function pretendStore(): void {
  if (import.meta.env.VITE_REVENUECAT_IOS_API_KEY !== STORE_KEY) return
  const phone = Capacitor as unknown as { nativePromise: (plugin: string, method: string, options?: unknown) => Promise<unknown> }
  const real = phone.nativePromise
  phone.nativePromise = (plugin, method, options) => {
    if (plugin !== 'Purchases') return real(plugin, method, options)
    if (method.startsWith('purchase')) return Promise.reject(Object.assign(new Error('Nothing is sold here'), { code: '1', userCancelled: true }))
    return Promise.resolve(STORE[method] ?? {})
  }
  void logEvidence('DECANTI_STORE stands in for the App Store: its prices are made up')
}
