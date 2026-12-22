// Who is Pro when the account can't be asked (#462). Pro, free and unknown are
// three answers: only "free" takes Pro away.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const store = new Map<string, string>()
let full = false
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('QuotaExceededError')
      store.set(key, value)
    },
    removeItem: (key: string) => void store.delete(key),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
  },
})

const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null }, define: { 'import.meta.env.VITE_ADMOB_TEST_MODE': '"false"' },
})
after(() => vite.close())
const { applyProfilePlan, createProfileOrder, loadSavedPro, planFromProfile, PRO_TRUST_DAYS, saveProPlan } = (await vite.ssrLoadModule('/src/pro.ts')) as typeof import('../src/pro.ts')
const { mapProfileRow } = (await vite.ssrLoadModule('/src/lib/profileDb.ts')) as typeof import('../src/lib/profileDb.ts')
const { clearLocalAccountData, clearLocalProgressData } = (await vite.ssrLoadModule('/src/lib/clearLocalAccount.ts')) as typeof import('../src/lib/clearLocalAccount.ts')
const { adsEnabledForAccount } = (await vite.ssrLoadModule('/src/lib/adConfig.ts')) as typeof import('../src/lib/adConfig.ts')

const FLAG = 'decanti.pro.v1'
const PLAN = 'decanti.pro-plan.v1'
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 22, 12)
const at = (days: number) => NOW + days * DAY
const iso = (days: number) => new Date(at(days)).toISOString()
const PAID = { isPro: true, proUntil: null }
const FREE = { isPro: false, proUntil: null }
const saved = (id: string | null = 'a', now = NOW) => loadSavedPro(id, false, now)
const record = () => JSON.parse(store.get(PLAN)!) as { accountId: string; confirmedAt: number }

beforeEach(() => {
  store.clear()
  full = false
})

test('a profile says Pro, free or nothing', () => {
  assert.equal(planFromProfile(PAID, NOW), 'pro')
  assert.equal(planFromProfile({ isPro: false, proUntil: iso(1) }, NOW), 'pro')
  assert.equal(planFromProfile(FREE, NOW), 'free')
  assert.equal(planFromProfile({ isPro: false, proUntil: iso(-1) }, NOW), 'free')
  assert.equal(planFromProfile(null, NOW), 'unknown')
  // Saving a name returns the row without `pro_until`: no word on invite Pro.
  const row = { id: 'a', display_name: 'A', email: 'a@example.com', is_pro: false }
  assert.equal(planFromProfile(mapProfileRow(row as never), NOW), 'unknown')
  assert.equal(planFromProfile(mapProfileRow({ ...row, pro_until: null } as never), NOW), 'free')
})

test('unknown keeps Pro and its date, however often; free takes it away at once', () => {
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  for (const day of [1, 2]) assert.equal(applyProfilePlan('a', null, at(day)), true)
  assert.equal(store.get(FLAG), 'active')
  assert.equal(record().confirmedAt, NOW)
  assert.equal(applyProfilePlan('a', FREE, at(3)), false)
  assert.equal(store.size, 0)
  assert.equal(applyProfilePlan('a', null, at(3)), false)
})

test('paid Pro is trusted for 30 days after the last load that confirmed it, and each load renews it', () => {
  assert.equal(PRO_TRUST_DAYS, 30)
  applyProfilePlan('a', PAID, NOW)
  assert.equal(saved('a', at(29)), true)
  assert.equal(saved('a', at(31)), false)
  assert.equal(applyProfilePlan('a', null, at(31)), false)
  assert.equal(applyProfilePlan('a', PAID, at(31)), true)
  assert.equal(saved('a', at(60)), true)
})

test('invite Pro lasts until its own end date, and no longer', () => {
  applyProfilePlan('a', { isPro: false, proUntil: iso(1) }, NOW)
  assert.equal(saved(), true)
  assert.equal(saved('a', at(1) + 1), false)
  // An end date past day 30 is exact too.
  applyProfilePlan('a', { isPro: false, proUntil: iso(90) }, NOW)
  assert.equal(saved('a', at(60)), true)
})

test('a confirmation from the future is not trusted past a day', () => {
  applyProfilePlan('a', { isPro: true, proUntil: iso(90) }, NOW)
  assert.equal(saved('a', at(-0.9)), true)
  assert.equal(saved('a', at(-1.1)), false)
})

test("one account's Pro is never another's", () => {
  applyProfilePlan('a', PAID, NOW)
  assert.equal(saved('b'), false)
  assert.equal(applyProfilePlan('b', null, NOW), false)
  assert.equal(saved(null), false)
  assert.equal(saved('a'), true)
  // B's free load drops the saved plan; A's own next load brings it back.
  applyProfilePlan('b', FREE, NOW)
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  assert.equal(saved('a'), true)
})

test('the flag an older build left is adopted once, for the account signed in, from now', () => {
  store.set(FLAG, 'active')
  assert.equal(saved(null), false)
  assert.equal(store.has(PLAN), false)
  assert.equal(saved('a'), true)
  assert.deepEqual([record().accountId, record().confirmedAt], ['a', NOW])
  assert.equal(saved('b'), false)
  assert.equal(saved('a', at(29)), true)
  assert.equal(record().confirmedAt, NOW)
  assert.equal(saved('a', at(31)), false)
})

test('nothing saved, half saved or unreadable is free', () => {
  assert.equal(saved(), false)
  assert.equal(applyProfilePlan('a', null, NOW), false)
  assert.equal(store.size, 0)
  for (const broken of ['', '{', 'null', '{}', '{"accountId":"a"}']) {
    store.clear()
    store.set(FLAG, 'active').set(PLAN, broken)
    assert.equal(saved(), false, broken)
  }
  // An older build took the flag away and knows nothing of the record.
  applyProfilePlan('a', PAID, NOW)
  store.delete(FLAG)
  assert.equal(saved(), false)
})

test('a purchase, restore or code is saved for the account', () => {
  saveProPlan('a', undefined, NOW)
  assert.equal(applyProfilePlan('a', null, at(1)), true)
  assert.equal(saved('b'), false)
})

test('full storage never costs an online member Pro', () => {
  full = true
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
})

test('a build with no backend follows the flag alone', () => {
  assert.equal(loadSavedPro(null, true), false)
  saveProPlan(null)
  assert.deepEqual([...store], [[FLAG, 'active']])
  assert.equal(loadSavedPro(null, true, at(400)), true)
})

test('a progress reset keeps the plan and its record; deleting the account removes both', () => {
  applyProfilePlan('a', { isPro: false, proUntil: iso(5) }, at(-3))
  const before = [...store]
  clearLocalProgressData('a')
  // Compared before anything reads the plan: a lost record would be adopted again from the flag.
  assert.deepEqual([...store], before)
  assert.deepEqual(before.map(([key]) => key).sort(), [PLAN, FLAG])
  clearLocalAccountData()
  assert.equal(store.size, 0)
})

test('ads: the profile decides once it is there, the saved plan until then', () => {
  const ads = (profileLoaded: boolean, profileIsPro: boolean | undefined, localPro: boolean) =>
    adsEnabledForAccount({ signedIn: true, profileLoaded, profileIsPro, localPro })
  // Offline: the load gave up with no profile.
  assert.equal(ads(true, undefined, true), false)
  assert.equal(ads(true, undefined, false), true)
  // Still loading.
  assert.equal(ads(false, undefined, true), false)
  assert.equal(ads(false, undefined, false), true)
  assert.equal(ads(true, true, false), false)
  assert.equal(ads(true, false, false), true)
})

test('an answer is out of date once a later read or an unlock for that account was used', () => {
  const order = createProfileOrder()
  const [first, second] = [order.start(), order.start()]
  assert.equal(order.take('a', first), true)
  assert.equal(order.take('a', second), true)
  assert.equal(order.take('a', first), false)
  const before = order.start()
  order.unlocked('a')
  assert.equal(order.take('a', before), false)
  assert.equal(order.take('b', before), true)
  assert.equal(order.take('a', order.start()), true)
})

test('after a store unlock, "free" stands aside for that account until a read says paid', () => {
  const order = createProfileOrder()
  // A promo code: the server is the one that granted it, so it is taken at its word.
  order.unlocked('a')
  assert.equal(order.answer('a', FREE).isPro, false)
  order.unlocked('a', true)
  assert.deepEqual([order.answer('a', FREE).isPro, order.answer('a', FREE).isPro], [true, true])
  assert.equal(order.answer('b', FREE).isPro, false)
  // The server caught up: its next "free" counts again.
  assert.equal(order.answer('a', PAID).isPro, true)
  assert.equal(order.answer('a', FREE).isPro, false)
  order.unlocked('a', true)
  order.forgetStore()
  assert.equal(order.answer('a', FREE).isPro, false)
})
