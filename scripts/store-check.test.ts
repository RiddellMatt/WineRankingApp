// The launch's store check (#525): what it asks the store, in which order, and what
// it answers when the store, the sync or the signed-in account changes under it.
// The store SDK is a fake: how the real one behaves needs a phone.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
type Info = { entitlements: { verification?: string; active: Record<string, { isActive: boolean }> } }
const SUBSCRIBED: Info = { entitlements: { active: { pro: { isActive: true } } } }
const NOTHING: Info = { entitlements: { active: {} } }

/** A store that knows its accounts, and the record it cached for each. */
const fake = {
  platform: 'ios',
  calls: [] as string[],
  user: '$anon',
  live: new Map<string, Info>(),
  cached: new Map<string, Info>(),
  storeDown: false,
  optedOut: false,
  /** Runs before a call is answered. */
  before: {} as Record<string, (() => unknown) | undefined>,
  sync: (async () => ({ synced: true, isPro: true })) as () => Promise<unknown>,
  reported: [] as { error: Error; context: Record<string, unknown> }[],
}
const DOWN = () => {
  throw new Error('The network connection was lost.')
}
const sdk = new Proxy({}, {
  get: (_, name: string) => async (options?: { appUserID?: string }) => {
    fake.calls.push(options?.appUserID ? `${name} ${options.appUserID}` : name)
    if (name === 'logIn') fake.user = options!.appUserID!
    if (name === 'invalidateCustomerInfoCache') fake.cached.delete(fake.user)
    const answer = {
      getCustomerInfo: () => ({ customerInfo: fake.cached.get(fake.user) ?? (fake.storeDown ? DOWN() : (fake.live.get(fake.user) ?? NOTHING)) }),
      isAnonymous: () => ({ isAnonymous: fake.user === '$anon' }),
      getOfferings: () => ({ current: { annual: {}, availablePackages: [] } }),
      purchasePackage: () => ({ customerInfo: fake.live.get(fake.user) ?? NOTHING }),
      restorePurchases: () => ({ customerInfo: fake.live.get(fake.user) ?? NOTHING }),
    }[name]?.()
    await fake.before[name]?.()
    if (name === 'logOut') fake.user = '$anon'
    return name === 'getAppUserID' ? { appUserID: fake.user } : answer
  },
})
Object.assign(globalThis, { storeCheckFake: fake, storeCheckSdk: sdk })

const stubs: Record<string, string> = {
  '@revenuecat/purchases-capacitor': 'export const Purchases = globalThis.storeCheckSdk; export const LOG_LEVEL = {}; export const INTRO_ELIGIBILITY_STATUS = {}',
  './iapApi': 'export const syncRevenueCatEntitlement = () => { globalThis.storeCheckFake.calls.push("sync"); return globalThis.storeCheckFake.sync() }',
  './analytics': 'export const captureError = (error, context) => void globalThis.storeCheckFake.reported.push({ error, context }); export const isAnalyticsOptedOut = () => globalThis.storeCheckFake.optedOut',
  './platform': 'export const nativePlatform = () => globalThis.storeCheckFake.platform; export const isNativeApp = () => true',
  './openUrl': 'export const openExternalUrl = async () => {}',
}
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  ssr: { noExternal: ['@revenuecat/purchases-capacitor'] },
  define: { 'import.meta.env.VITE_REVENUECAT_IOS_API_KEY': '"appl_fake"' },
  plugins: [{
    name: 'fake-store',
    enforce: 'pre',
    resolveId: (id) => (Object.hasOwn(stubs, id) ? `\0stub:${id}` : null),
    load: (id) => (id.startsWith('\0stub:') ? stubs[id.slice(6)] : null),
  }],
})
after(() => vite.close())

type Module = typeof import('../src/lib/revenueCat.ts')
/** A fresh start of the app: nothing configured, nothing reported. */
async function start(): Promise<Module> {
  vite.moduleGraph.invalidateAll()
  return (await vite.ssrLoadModule('/src/lib/revenueCat.ts')) as Module
}
/** Settles once the store is asked `name`, and holds its answer until `go`. */
function hold(name: string) {
  const asked = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<void>()
  fake.before[name] = () => {
    fake.before[name] = undefined
    asked.resolve()
    return answer.promise
  }
  return { asked: asked.promise, go: () => answer.resolve() }
}
/** Apple's search-ad token goes to RevenueCat (#538). */
const AD_TOKEN = 'enableAdServicesAttributionTokenCollection'
const syncs = () => fake.calls.filter((call) => call === 'sync').length

beforeEach(() => {
  Object.assign(fake, { platform: 'ios', calls: [], user: '$anon', live: new Map(), cached: new Map(), storeDown: false, optedOut: false, before: {}, sync: async () => ({ synced: true, isPro: true }), reported: [] })
})

test('subscribed: confirmed once the server has it, unconfirmed when the sync fails or still says no', async () => {
  fake.live.set(A, SUBSCRIBED)
  assert.equal(await (await start()).askStoreForPro(A), 'confirmed')
  const misses: (() => Promise<unknown>)[] = [
    async () => { throw new Error('Could not verify subscription status.') },
    async () => { throw new TypeError('Failed to fetch') },
    async () => ({ synced: true, isPro: false }),
    async () => ({ synced: false, isPro: false, skipped: 'no profile' }),
    async () => ({}),
  ]
  for (const sync of misses) {
    fake.sync = sync
    assert.equal(await (await start()).askStoreForPro(A), 'unconfirmed')
  }
})

test('expired, refunded or never subscribed: inactive, and the server is not asked', async () => {
  const { askStoreForPro } = await start()
  assert.equal(await askStoreForPro(A), 'inactive')
  fake.live.set(A, { entitlements: { active: { pro: { isActive: false } } } })
  assert.equal(await askStoreForPro(A), 'inactive')
  assert.equal(syncs(), 0)
})

test('the cached record is dropped before the store is asked, after the sign-in', async () => {
  fake.live.set(A, NOTHING)
  fake.cached.set(A, SUBSCRIBED)
  const { askStoreForPro } = await start()
  assert.equal(await askStoreForPro(A), 'inactive', 'the old record says subscribed')
  assert.deepEqual(fake.calls.filter((call) => !['setLogLevel', 'configure', AD_TOKEN].includes(call)), [`logIn ${A}`, 'invalidateCustomerInfoCache', 'getCustomerInfo', 'getAppUserID'])
})

test('the store can\'t be asked: unknown, even if the old record said subscribed', async () => {
  fake.cached.set(A, SUBSCRIBED)
  fake.storeDown = true
  assert.equal(await (await start()).askStoreForPro(A), 'unknown')
  // Each step failing on its own.
  fake.storeDown = false
  fake.live.set(A, SUBSCRIBED)
  for (const step of ['configure', 'logIn', 'invalidateCustomerInfoCache', 'getCustomerInfo', 'getAppUserID']) {
    fake.cached.set(A, SUBSCRIBED)
    fake.before = { [step]: DOWN }
    assert.equal(await (await start()).askStoreForPro(A), 'unknown', step)
  }
  assert.equal(syncs(), 0)
  assert.deepEqual(fake.reported, [])
})

// With no cached record and RevenueCat answering 5xx, the pinned native SDKs succeed with a
// record built from the phone's Apple ID or Play account, labelled with whoever is signed in.
test('an answer RevenueCat\'s server didn\'t give is unknown: an outage grants nobody Pro', async () => {
  const builtOnPhone = (info: Info, verification: string): Info => ({ entitlements: { ...info.entitlements, verification } })
  fake.sync = async () => { throw new Error('Could not verify subscription status.') }
  for (const verification of ['VERIFIED_ON_DEVICE', 'FAILED']) {
    for (const info of [SUBSCRIBED, NOTHING]) {
      // B on the phone A subscribed on, and A herself.
      for (const account of [B, A]) {
        fake.live.set(account, builtOnPhone(info, verification))
        assert.equal(await (await start()).askStoreForPro(account), 'unknown', `${verification} ${account}`)
      }
    }
  }
  assert.equal(syncs(), 0)
  assert.deepEqual(fake.reported, [])
})

// Verification is informational by default in the pinned SDKs, which the app leaves alone.
test('a server\'s answer still counts, whether or not its signature was asked for', async () => {
  fake.sync = async () => ({ isPro: false })
  for (const verification of ['VERIFIED', 'NOT_REQUESTED']) {
    fake.live.set(A, { entitlements: { ...SUBSCRIBED.entitlements, verification } })
    assert.equal(await (await start()).askStoreForPro(A), 'unconfirmed', verification)
    fake.live.set(A, { entitlements: { ...NOTHING.entitlements, verification } })
    assert.equal(await (await start()).askStoreForPro(A), 'inactive', verification)
  }
})

test('an answer for another account counts for nobody', async () => {
  fake.live.set(A, SUBSCRIBED)
  fake.live.set('someone-else', SUBSCRIBED)
  // The store ends up on another account without the app asking for it.
  fake.before.getCustomerInfo = () => void (fake.user = 'someone-else')
  assert.equal(await (await start()).askStoreForPro(A), 'unknown')
  assert.equal(syncs(), 0)
})

test('A signs out and B signs in while A\'s check is out, at every step: nothing for A, and B gets their own answer', async () => {
  fake.live.set(A, SUBSCRIBED)
  for (const step of ['configure', 'logIn', 'invalidateCustomerInfoCache', 'getCustomerInfo', 'getAppUserID', 'sync']) {
    Object.assign(fake, { user: '$anon', calls: [], reported: [], before: {} })
    const store = await start()
    const held = hold(step)
    if (step === 'sync') {
      fake.sync = async () => {
        await fake.before.sync?.()
        return { isPro: false }
      }
    }
    const answer = store.askStoreForPro(A)
    await held.asked
    const change = [store.syncRevenueCatUser(null), store.syncRevenueCatUser(B)]
    const theirs = store.askStoreForPro(B)
    held.go()
    await Promise.all(change)
    assert.deepEqual([await answer, await theirs], ['unknown', 'inactive'], step)
    assert.equal(fake.user, B, `${step}: the store is left on B`)
    assert.deepEqual(fake.reported, [], step)
  }
})

test('the check never restores, buys or moves a subscription', async () => {
  fake.sync = async () => { throw new Error('down') }
  for (const info of [SUBSCRIBED, NOTHING]) {
    fake.live.set(A, info)
    await (await start()).askStoreForPro(A)
  }
  const allowed = new Set(['setLogLevel', 'configure', AD_TOKEN, `logIn ${A}`, 'invalidateCustomerInfoCache', 'getCustomerInfo', 'getAppUserID', 'sync'])
  assert.deepEqual(fake.calls.filter((call) => !allowed.has(call)), [])
})

test('RevenueCat gets the Apple ads token once per run, after it is set up, on an iPhone that shares usage (#538)', async () => {
  const asked = () => fake.calls.filter((call) => call === AD_TOKEN).length
  const store = await start()
  await store.syncRevenueCatUser(A)
  await store.askStoreForPro(A)
  assert.equal(asked(), 1)
  assert.ok(fake.calls.indexOf(AD_TOKEN) > fake.calls.indexOf('configure'))
  fake.calls = []
  fake.optedOut = true
  await (await start()).syncRevenueCatUser(A)
  Object.assign(fake, { optedOut: false, platform: 'android' })
  await (await start()).syncRevenueCatUser(A)
  assert.equal(asked(), 0)
})

test('an ads token that fails or never comes back holds nothing up', async () => {
  fake.live.set(A, SUBSCRIBED)
  fake.before = { [AD_TOKEN]: DOWN }
  assert.equal(await (await start()).askStoreForPro(A), 'confirmed')
  fake.before = { [AD_TOKEN]: () => new Promise(() => {}) }
  assert.equal(await (await start()).askStoreForPro(A), 'confirmed')
})

test('a launch\'s "nobody is signed in" that comes late doesn\'t sign the saved account out of the store', async () => {
  // The store remembers A from the last run. The app starts with no session, then finds A's.
  fake.user = A
  fake.live.set(A, SUBSCRIBED)
  const store = await start()
  const held = hold('isAnonymous')
  const nobody = store.syncRevenueCatUser(null)
  await held.asked
  const answer = store.askStoreForPro(A)
  const signedIn = store.syncRevenueCatUser(A)
  assert.equal(await answer, 'confirmed')
  held.go()
  await Promise.all([nobody, signedIn])
  assert.deepEqual([fake.user, fake.calls.includes('logOut')], [A, false])
  // A real sign-out still reaches the store.
  await store.syncRevenueCatUser(null)
  assert.equal(fake.user, '$anon')
})

test('a mismatch is reported once per app run, with nothing about the person', async () => {
  fake.live.set(A, SUBSCRIBED)
  fake.sync = async () => { throw new Error(`No profile row for ${A} sam@example.com`) }
  const store = await start()
  await store.askStoreForPro(A)
  fake.sync = async () => ({ isPro: false })
  await store.askStoreForPro(A)
  assert.equal(fake.reported.length, 1)
  const [{ error, context }] = fake.reported
  assert.deepEqual(context, { source: 'store_check', reason: 'sync_failed' })
  assert.equal(error.message, 'The store has an active subscription the server has not confirmed')
  // The next run reports again, and an agreement never does.
  await (await start()).askStoreForPro(A)
  assert.deepEqual(fake.reported.map((report) => report.context.reason), ['sync_failed', 'server_says_free'])
  fake.sync = async () => ({ isPro: true })
  await (await start()).askStoreForPro(A)
  assert.equal(fake.reported.length, 2)
})

test('a build without a store (web) asks nothing', async () => {
  fake.platform = 'web'
  assert.equal(await (await start()).askStoreForPro(A), 'unknown')
  assert.deepEqual(fake.calls, [])
})

// #603: only an error said so before, so the app could say Pro was on an account that didn't have it.
test('a purchase or restore the server answers "not Pro" to says it is not linked, as an error does', async () => {
  fake.live.set(A, SUBSCRIBED)
  const note = /We couldn't link it to your account yet\. See More > Subscription\.$/
  const both = async () => {
    const store = await start()
    fake.before = {}
    await store.syncRevenueCatUser(A)
    return [await store.purchaseDecantiPro('annual'), await store.restoreDecantiPro(A)]
  }
  for (const sync of [async () => ({ synced: true, isPro: false }), async () => ({}), async () => { throw new Error('down') }]) {
    fake.sync = sync
    const [bought, restored] = await both()
    assert.equal(bought.status, 'purchased')
    assert.match(bought.syncNote, note)
    assert.equal(restored.restored, true)
    assert.match(restored.syncNote, note)
    assert.doesNotMatch(bought.syncNote + restored.syncNote, /Restore purchases/)
  }
  fake.sync = async () => ({ synced: true, isPro: true })
  assert.deepEqual(await both(), [{ status: 'purchased' }, { restored: true }])
})

test('a payment waiting for approval is noted, also when the second way to buy then fails another way (#877)', async () => {
  const pending = async () => ((await vite.ssrLoadModule('/src/lib/pendingPurchase.ts')) as typeof import('../src/lib/pendingPurchase.ts')).purchasePending()
  const failing = async (error: unknown) => {
    const store = await start()
    fake.before.purchasePackage = () => { throw error }
    await assert.rejects(store.purchaseDecantiPro('annual'))
    return pending()
  }
  assert.equal(await failing(Object.assign(new Error('The payment is pending.'), { code: '20' })), true)
  assert.equal(await failing(new Error('The store is down.')), false)
})
