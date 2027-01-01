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
const { applyProfilePlan, createProfileOrder, hasSavedPlan, loadSavedPro, noteUnconfirmedOpen, planFromProfile, planIsKnown, PRO_TRUST_DAYS, PRO_TRUST_OPENS, saveProPlan, saveUnlockedPro } = (await vite.ssrLoadModule('/src/pro.ts')) as typeof import('../src/pro.ts')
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
const record = () => JSON.parse(store.get(PLAN)!) as { accountId: string; seenAt: number; unconfirmedSince: number | null; unconfirmedOpens: number }
/** An open that can't read the profile, as the app runs it: what the first frame shows, then the failed load. */
function openUnread(id: string, now: number): boolean {
  const first = saved(id, now)
  return !noteUnconfirmedOpen(id, true, now) && first
}

beforeEach(() => {
  store.clear()
  full = false
})

test("the plan is known once it was read as free, or is saved on the phone (#1070)", () => {
  // Nothing read or saved: "not Pro" is only the want of an answer.
  assert.equal(planIsKnown('new'), false)
  applyProfilePlan('new', null, NOW)
  applyProfilePlan('new', { isPro: false }, NOW)
  assert.equal(planIsKnown('new'), false, 'no answer, or one without the columns that decide')
  applyProfilePlan('new', FREE, NOW)
  assert.equal(planIsKnown('new'), true)
  assert.equal(planIsKnown('someone else'), false)
  // Pro since: the free answer no longer counts once the saved plan is gone.
  saveUnlockedPro('new', PAID, NOW)
  assert.equal(planIsKnown('new'), true)
  store.clear()
  assert.equal(planIsKnown('new'), false)
  // A saved plan that has run out is still one.
  applyProfilePlan('old', PAID, NOW)
  noteUnconfirmedOpen('old', true, NOW)
  assert.equal(loadSavedPro('old', false, at(PRO_TRUST_DAYS + 1)), false)
  assert.equal(planIsKnown('old'), true)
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

test('a saved plan is there for its own account, run out or not, until someone reads "free" (#564)', () => {
  assert.equal(hasSavedPlan('a'), false)
  saveProPlan('a', PAID, NOW)
  assert.deepEqual([hasSavedPlan('a'), hasSavedPlan('b')], [true, false])
  noteUnconfirmedOpen('a', true, NOW)
  assert.equal(noteUnconfirmedOpen('a', true, at(PRO_TRUST_DAYS + 1)), true, 'run out')
  assert.equal(hasSavedPlan('a'), true)
  applyProfilePlan('b', FREE, NOW)
  assert.equal(hasSavedPlan('a'), false)
})

test('unknown keeps Pro and what is saved, however often; free takes it away at once', () => {
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  for (const day of [1, 2]) assert.equal(applyProfilePlan('a', null, at(day)), true)
  assert.equal(store.get(FLAG), 'active')
  assert.deepEqual([record().seenAt, record().unconfirmedSince], [NOW, null])
  assert.equal(applyProfilePlan('a', FREE, at(3)), false)
  assert.equal(store.size, 0)
  assert.equal(applyProfilePlan('a', null, at(3)), false)
})

test('paid Pro: 7 days, from the first open that could not read the profile, not from the last load', () => {
  assert.equal(PRO_TRUST_DAYS, 7)
  // Last confirmed 9 or 90 days ago: still Pro, also while an online load is on its way.
  for (const ago of [9, 90]) {
    applyProfilePlan('a', PAID, at(-ago))
    assert.equal(saved('a', NOW), true)
    assert.equal(openUnread('a', NOW), true)
    assert.equal(record().unconfirmedSince, NOW)
  }
  assert.equal(saved('a', at(6)), true)
  assert.equal(saved('a', at(7)), true)
  assert.equal(saved('a', at(8)), false)
  assert.equal(openUnread('a', at(8)), false)
})

test('later unread opens and tries do not move the start; a load that says paid clears it', () => {
  applyProfilePlan('a', PAID, at(-9))
  for (const day of [0, 3, 6]) assert.equal(openUnread('a', at(day)), true)
  noteUnconfirmedOpen('a', false, at(6))
  assert.deepEqual([record().unconfirmedSince, record().unconfirmedOpens], [NOW, 3])
  assert.equal(openUnread('a', at(8)), false)
  // The next load that confirms it brings Pro back, with a full 7 days for next time.
  assert.equal(applyProfilePlan('a', PAID, at(8)), true)
  assert.deepEqual([record().unconfirmedSince, record().unconfirmedOpens], [null, 0])
  assert.equal(openUnread('a', at(40)), true)
  assert.equal(saved('a', at(46)), true)
  assert.equal(saved('a', at(48)), false)
})

test('an app left open past day 7 is told when it tries again', () => {
  applyProfilePlan('a', PAID, NOW)
  assert.equal(noteUnconfirmedOpen('a', true, NOW), false)
  assert.equal(noteUnconfirmedOpen('a', false, at(6)), false)
  assert.equal(noteUnconfirmedOpen('a', false, at(8)), true)
})

test('invite Pro lasts until its own end date, and no longer', () => {
  applyProfilePlan('a', { isPro: false, proUntil: iso(1) }, NOW)
  assert.equal(saved(), true)
  assert.equal(saved('a', at(1) + 1), false)
  // The 7 days don't cut it short, nor does any number of opens.
  applyProfilePlan('a', { isPro: false, proUntil: iso(90) }, NOW)
  for (let open = 0; open <= PRO_TRUST_OPENS; open++) noteUnconfirmedOpen('a', true, at(1))
  assert.equal(saved('a', at(60)), true)
  assert.equal(saved('a', at(91)), false)
})

test("phone clock: more than a day behind a time already seen isn't trusted, so nor is a start in the future", () => {
  applyProfilePlan('a', { isPro: true, proUntil: iso(90) }, NOW)
  assert.equal(saved('a', at(-0.9)), true)
  assert.equal(saved('a', at(-1.1)), false)
  assert.equal(openUnread('a', at(-1.1)), false)
  // The clock was years ahead at the first unread open, then put right.
  applyProfilePlan('a', PAID, NOW)
  assert.equal(openUnread('a', at(400)), true)
  assert.equal(record().unconfirmedSince, at(400))
  assert.equal(saved('a', at(1)), false)
  assert.equal(applyProfilePlan('a', PAID, at(1)), true)
  assert.equal(saved('a', at(1)), true)
})

test('phone clock: set back by less than a day, the days used stay used', () => {
  applyProfilePlan('a', PAID, NOW)
  openUnread('a', NOW)
  assert.equal(openUnread('a', at(6.9)), true)
  assert.equal(openUnread('a', at(6)), true)
  assert.deepEqual([record().seenAt, record().unconfirmedSince], [at(6.9), NOW])
  assert.equal(openUnread('a', at(7.1)), false)
  // Once over, a small step back doesn't bring it back; nor does it stretch an invite's end date.
  assert.equal(saved('a', at(6.5)), false)
  applyProfilePlan('a', { isPro: false, proUntil: iso(1) }, NOW)
  assert.equal(openUnread('a', at(1.1)), false)
  assert.equal(saved('a', at(0.9)), false)
})

test('phone clock: held still by setting it back every time, the opens run out', () => {
  applyProfilePlan('a', PAID, NOW)
  let opens = 0
  while (opens < 1000 && openUnread('a', NOW)) opens++
  assert.equal(opens, PRO_TRUST_OPENS)
  assert.equal(PRO_TRUST_OPENS, 140)
  assert.equal(saved('a', NOW), false)
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  assert.equal(openUnread('a', NOW), true)
})

test("one account's Pro is never another's", () => {
  applyProfilePlan('a', PAID, NOW)
  assert.equal(saved('b'), false)
  assert.equal(applyProfilePlan('b', null, NOW), false)
  assert.equal(saved(null), false)
  assert.equal(saved('a'), true)
  // Nor are the 7 days: B's unread open leaves A's alone, and B's own Pro starts without them.
  openUnread('a', NOW)
  const before = store.get(PLAN)
  assert.equal(noteUnconfirmedOpen('b', true, at(3)), false)
  assert.equal(store.get(PLAN), before)
  applyProfilePlan('b', PAID, at(9))
  assert.deepEqual([record().accountId, record().unconfirmedSince], ['b', null])
  assert.equal(openUnread('b', at(9)), true)
  // B's free load drops the saved plan; A's own next load brings it back.
  applyProfilePlan('b', FREE, NOW)
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  assert.equal(saved('a'), true)
})

test('the flag an older build left is adopted once, for the account signed in; its 7 days wait for an unread open', () => {
  store.set(FLAG, 'active')
  assert.equal(saved(null), false)
  assert.equal(store.has(PLAN), false)
  assert.equal(saved('a'), true)
  assert.deepEqual([record().accountId, record().unconfirmedSince], ['a', null])
  assert.equal(saved('b'), false)
  assert.equal(openUnread('a', at(29)), true)
  assert.equal(record().unconfirmedSince, at(29))
  assert.equal(saved('a', at(35)), true)
  assert.equal(saved('a', at(37)), false)
})

test('nothing saved, half saved or unreadable is free', () => {
  assert.equal(saved(), false)
  assert.equal(applyProfilePlan('a', null, NOW), false)
  assert.equal(noteUnconfirmedOpen('a', true, NOW), false)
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

test('a purchase, restore or code is saved for the account and clears its 7 days', () => {
  applyProfilePlan('a', PAID, at(-9))
  openUnread('a', at(-8))
  assert.equal(saved('a', NOW), false)
  saveUnlockedPro('a', undefined, NOW)
  assert.equal(applyProfilePlan('a', null, at(1)), true)
  assert.equal(record().unconfirmedSince, null)
  assert.equal(saved('b'), false)
})

test('full storage never costs an online member Pro', () => {
  full = true
  assert.equal(applyProfilePlan('a', PAID, NOW), true)
  assert.equal(noteUnconfirmedOpen('a', true, NOW), false)
})

test('a build with no backend follows the flag alone', () => {
  assert.equal(loadSavedPro(null, true), false)
  saveProPlan(null)
  assert.deepEqual([...store], [[FLAG, 'active']])
  assert.equal(loadSavedPro(null, true, at(400)), true)
})

test('a progress reset keeps the plan and its record; deleting the account removes both', () => {
  applyProfilePlan('a', { isPro: false, proUntil: iso(5) }, at(-3))
  noteUnconfirmedOpen('a', true, at(-2))
  const before = [...store]
  clearLocalProgressData('a')
  // Compared before anything reads the plan: a lost record would be adopted again from the flag.
  assert.deepEqual([...store], before)
  assert.deepEqual(before.map(([key]) => key).sort(), [PLAN, FLAG])
  clearLocalAccountData('a')
  assert.equal(store.size, 0)
})

test('ads wait until the account is known to be free; Pro on either side means none (#558)', () => {
  const ads = (planRead: boolean, profileIsPro: boolean, localPro: boolean, signedIn = true) =>
    adsEnabledForAccount({ signedIn, planRead, profileIsPro, localPro })
  // Still loading, or the load gave up: it may be a member on a new phone.
  assert.equal(ads(false, false, false), false)
  assert.equal(ads(false, false, true), false)
  assert.equal(ads(true, true, false), false)
  // Pro from invites: the profile's paid flag is off, its end date is saved with the plan.
  assert.equal(ads(true, false, true), false)
  assert.equal(ads(true, false, false), true)
  // Nobody signed in (a build with no backend): the phone's own flag is the plan.
  assert.equal(ads(false, false, false, false), true)
  assert.equal(ads(false, false, true, false), false)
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

test('a free answer that came but is not used yet blocks older Pro answers, and nothing else (#475)', () => {
  const order = createProfileOrder()
  const [older, free, newer] = [order.start(), order.start(), order.start()]
  order.heardFree('a', free)
  assert.equal(order.take('a', older, true), false)
  // Another account's, an older "free", its own turn at the end of the load, and a newer Pro all count.
  assert.equal(order.take('b', older, true), true)
  assert.equal(order.take('a', older), true)
  assert.equal(order.take('a', free), true)
  assert.equal(order.take('a', newer, true), true)
  // Heard out of order: the newest one still stands.
  const [first, second, third] = [order.start(), order.start(), order.start()]
  order.heardFree('a', third)
  order.heardFree('a', first)
  assert.equal(order.take('a', second, true), false)
  // Pro unlocked since: the reads after it count.
  order.unlocked('a')
  assert.equal(order.take('a', order.start(), true), true)
})

test('the same answer can be used early and again at the end of its load (#475)', () => {
  const order = createProfileOrder()
  const [early, later] = [order.start(), order.start()]
  assert.equal(order.take('a', early, true), true)
  assert.equal(order.take('a', early, true), true)
  assert.equal(order.take('a', later), true)
  assert.equal(order.take('a', early, true), false)
})

test('a "paid" the app made itself doesn\'t end a store unlock (#475)', () => {
  const order = createProfileOrder()
  const paid = { isPro: true, proUntil: null }
  const free = { isPro: false, proUntil: null }
  order.unlocked('a', true)
  assert.equal(order.answer('a', paid, false), paid)
  assert.equal(order.answer('a', free).isPro, true)
  // Without an unlock it changes nothing either way.
  assert.equal(order.answer('b', paid, false), paid)
  assert.equal(order.answer('b', free), free)
  // A read that says paid does end it.
  order.answer('a', paid)
  assert.equal(order.answer('a', free), free)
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

test('a launch store check that found the subscription stands like a purchase, until the server says paid (#525)', () => {
  const order = createProfileOrder()
  assert.equal(order.storeSaysPro('a', order.start()), true)
  assert.deepEqual([order.answer('a', FREE).isPro, order.answer('b', FREE).isPro], [true, false])
  // Saved like a purchase: the 7 days start afresh, and it is this account's only.
  saveUnlockedPro('a', order.answer('a', FREE), NOW)
  assert.deepEqual([saved('a', at(30)), saved('b', at(30))], [true, false])
  order.answer('a', PAID)
  assert.equal(order.answer('a', FREE).isPro, false)
  assert.equal(applyProfilePlan('a', FREE, NOW), false)
  assert.equal(store.size, 0)
})

test('a store check is out of date once the server said paid, the store said no or the person signed out (#525)', () => {
  for (const since of ['paid', 'inactive', 'signed out'] as const) {
    const order = createProfileOrder()
    const asked = order.start()
    if (since === 'paid') order.answer('a', PAID)
    if (since === 'inactive') order.storeSaysFree('a', order.start())
    if (since === 'signed out') order.forgetStore()
    assert.equal(order.storeSaysPro('a', asked), false, since)
    assert.equal(order.answer('a', FREE).isPro, false, since)
    // The next check counts.
    assert.equal(order.storeSaysPro('a', order.start()), true, since)
  }
})

test('the store saying no ends what it said before, but not a purchase made since it was asked (#525)', () => {
  const order = createProfileOrder()
  order.storeSaysPro('a', order.start())
  order.storeSaysFree('b', order.start())
  assert.equal(order.answer('a', FREE).isPro, true, 'that was about someone else')
  assert.equal(order.storeSaysFree('a', order.start()), true, 'used')
  assert.equal(order.answer('a', FREE).isPro, false)
  const asked = order.start()
  order.unlocked('a', true)
  assert.equal(order.storeSaysFree('a', asked), false, 'not used')
  assert.equal(order.answer('a', FREE).isPro, true)
  // Nor does a "no" asked before the latest "yes".
  const twice = createProfileOrder()
  const [first, no, second] = [twice.start(), twice.start(), twice.start()]
  twice.storeSaysPro('a', first)
  twice.storeSaysPro('a', second)
  twice.storeSaysFree('a', no)
  assert.equal(twice.answer('a', FREE).isPro, true)
  // And an older "yes" doesn't take the purchase's place.
  order.storeSaysPro('a', asked)
  order.storeSaysFree('a', asked)
  assert.equal(order.answer('a', FREE).isPro, true)
})

/** A launch load asks the store, is started over, and the new load reads "free". */
function startedOver() {
  const order = createProfileOrder()
  const asked = order.start()
  const free = order.start()
  order.heardFree('a', free)
  return { order, asked, free }
}

test('the server confirming the store check outranks a "free" it gave before and nobody has used yet (#908)', () => {
  const { order, asked, free } = startedOver()
  const inFlight = order.start()
  assert.equal(order.take('a', asked, true), false, 'without the confirmation')
  order.serverConfirmed('a', asked)
  assert.equal(order.take('a', asked, true), true)
  assert.equal(order.take('a', free), false)
  assert.equal(order.take('b', free), true, 'another account')
  // One that comes after it counts, even if it was asked for before.
  order.heardFree('a', inFlight)
  assert.equal(order.take('a', asked, true), false)
  assert.equal(order.take('a', inFlight), true)
  assert.equal(order.take('a', order.start()), true)
})

test('a confirmation asked for before a later answer that settled it changes nothing (#908)', () => {
  for (const since of ['paid', 'inactive', 'signed out', 'used'] as const) {
    const { order, asked, free } = startedOver()
    if (since === 'paid') order.answer('a', PAID)
    if (since === 'inactive') order.storeSaysFree('a', order.start())
    if (since === 'signed out') order.forgetStore()
    if (since === 'used') order.take('a', free)
    order.serverConfirmed('a', asked)
    assert.equal(order.take('a', asked, true), false, since)
    assert.equal(order.take('a', free), true, since)
  }
})

test('a later store check that says no brings the "free" back, an earlier one does not (#908)', () => {
  const { order, asked, free } = startedOver()
  const later = order.start()
  order.serverConfirmed('a', asked)
  order.storeSaysFree('a', asked - 1)
  assert.equal(order.take('a', free), false)
  order.storeSaysFree('a', later)
  assert.equal(order.take('a', asked, true), false)
  assert.equal(order.take('a', free), true)
})

test('three loads: whichever confirmation comes, every "free" from before it is out of date (#908)', () => {
  for (const which of [0, 1]) {
    const { order, asked, free } = startedOver()
    const checks = [asked, order.start()]
    const third = order.start()
    order.heardFree('a', third)
    order.serverConfirmed('a', checks[which])
    assert.equal(order.take('a', checks[which], true), true)
    assert.deepEqual([order.take('a', free), order.take('a', third)], [false, false])
  }
})

test('Pro the server confirmed late still runs out like any other (#908)', () => {
  const { order, asked } = startedOver()
  order.serverConfirmed('a', asked)
  assert.equal(applyProfilePlan('a', order.answer('a', { isPro: true, proUntil: iso(-1) }, false), NOW), true)
  noteUnconfirmedOpen('a', true, NOW)
  assert.deepEqual([saved('a', at(PRO_TRUST_DAYS)), saved('a', at(PRO_TRUST_DAYS + 1))], [true, false])
  // Not a purchase the server hasn't heard of: its next "free" ends it, a trial or invite that is over included.
  assert.equal(applyProfilePlan('a', order.answer('a', { isPro: false, proUntil: iso(-1) }), NOW), false)
  assert.equal(store.size, 0)
})
