// A finished deletion clears the deleted account's data and nobody else's (#768).
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types'

const stubs: Record<string, string> = {
  './invokeEdgeFunction': 'export const invokeEdgeFunction = () => globalThis.__deletion.answer()',
  './supabase': 'export const getSavedAccount = async () => globalThis.__deletion.saved; export const getSupabase = () => ({})',
  './platform': "export const isNativeApp = () => true; export const nativePlatform = () => 'ios'",
}
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  ssr: { noExternal: ['@capacitor/core'] },
  plugins: [{
    name: 'stubs', enforce: 'pre',
    resolveId: (id) => (Object.hasOwn(stubs, id) ? `\0stub:${id}` : null),
    load: (id) => (id.startsWith('\0stub:') ? stubs[id.slice(6)] : null),
  }],
})
after(() => vite.close())
const load = <T>(file: string) => vite.ssrLoadModule(`/src/${file}.ts`) as Promise<T>
const { deleteMyAccount } = await load<typeof import('../src/lib/deleteAccount')>('lib/deleteAccount')
const progress = await load<typeof import('../src/lib/progressStorage')>('lib/progressStorage')
const sync = await load<typeof import('../src/lib/cellarSync')>('lib/cellarSync')
const held = await load<typeof import('../src/lib/heldBackWines')>('lib/heldBackWines')
const carry = await load<typeof import('../src/lib/guestCarryOver')>('lib/guestCarryOver')
const consent = await load<typeof import('../src/lib/aiScanConsent')>('lib/aiScanConsent')
const { installSource } = await load<typeof import('../src/lib/installSource')>('lib/installSource')
const { rememberFriendRequestAddress } = await load<typeof import('../src/lib/friendRequestAddresses')>('lib/friendRequestAddresses')
const { saveProPlan, loadSavedPro } = await load<typeof import('../src/pro')>('pro')
const { snoozeRankingPrompt, saveLocalRankingPreference } = await load<typeof import('../src/lib/ranking')>('lib/ranking')
const { snoozeNamePrompt } = await load<typeof import('../src/lib/namePrompt')>('lib/namePrompt')
const reminders = await load<typeof import('../src/lib/howWasIt')>('lib/howWasIt')
const { resetAnalyticsUser } = await load<typeof import('../src/lib/analytics')>('lib/analytics')

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

const phone = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => phone.get(key) ?? null,
  setItem: (key: string, value: string) => void phone.set(key, value),
  removeItem: (key: string) => void phone.delete(key),
  key: (index: number) => [...phone.keys()][index] ?? null,
  get length() { return phone.size },
} })

type Answer = { data: unknown; error: Error | null }
const deletion: { answer: () => Promise<Answer>; saved: { id: string } | null } = { answer: async () => OK, saved: null }
;(globalThis as Record<string, unknown>).__deletion = deletion
const OK: Answer = { data: { ok: true, appleAccess: 'removed' }, error: null }

let cancelled: number
reminders.setNotificationsLoaderForTest(async () => ({
  notifications: { cancel: async ({ notifications }: { notifications: unknown[] }) => void (cancelled += notifications.length) } as never,
}))

const wine = (name: string) => ({ id: `id-${name}`, name, winery: 'House', vintage: 2019, status: 'tried', photos: [] }) as unknown as Wine

/** Every store that keeps something per account, for `id`. */
function fill(id: string) {
  sync.saveCellarCache(id, [wine(`cellar ${id}`)])
  sync.holdUpsert(id, wine(`unsent ${id}`), 'enjoyment' as never, 1)
  held.saveHeldBackWines(id, [wine(`held ${id}`)])
  phone.set(progress.badgeTiersStorageKey(id), '{}')
  phone.set(progress.journeyCompletionsStorageKey(id), '[]')
  snoozeRankingPrompt(id)
  snoozeNamePrompt(id)
  for (const key of ['user-guide.v1', 'cellar-example.dismissed', 'taste-prior.v1', 'taste-quiz-skipped.v1', 'level-seen']) phone.set(`decanti.${key}.${id}`, '1')
  consent.recordAiScanChoice(id, true)
  phone.set('decanti.progress-generation.v1', JSON.stringify({ ...JSON.parse(phone.get('decanti.progress-generation.v1') ?? '{}'), [id]: 3 }))
  installSource.markFirstInstall(id)
  carry.saveGuestCarryOver(id, [wine(`guest ${id}`)])
}
/** The stores with room for one account, which is `id`. */
function own(id: string) {
  saveProPlan(id)
  rememberFriendRequestAddress(id, 'f1', 'friend@example.com', [])
  for (const key of ['analyticsLastUser', 'analyticsClaimedUser', 'analyticsSignedUp']) phone.set(`decanti.${key}`, id)
}
const PLAN_KEYS = ['decanti.pro.v1', 'decanti.pro-plan.v1']
const OWNERLESS = [
  'decanti.wines.v1', 'wine-rank.wines.v1', 'wine-rank.pro.v1', 'decanti.badge-tiers.v1', 'decanti.journey-completions.v1',
  'decanti.badge-catchup-testing.v1', 'decanti.monthly-challenge-join.v1', 'decanti.custom-tasting-tags', 'decanti.session-ended.v1',
  'cellar-rank.ranking-preference', 'cellar-rank.ranking-preference-setup-done',
  'decanti.ranking-preference', 'decanti.ranking-preference-setup-done', 'decanti.ranking-prompt-snoozed.guest', 'decanti.how-was-it.v1',
]
const DEVICE = [
  'decanti.theme', 'decanti.app-icon', 'decanti.shop-age-ok.v1', 'decanti.analyticsOptOut', 'decanti.push-install.v1', 'decanti.device-id',
  'decanti.referral-code', 'decanti.store-review-asked', 'decanti.guest-nudge-dismissed-at',
]
function fillPhone() {
  for (const key of [...OWNERLESS, ...DEVICE]) phone.set(key, '1')
  saveLocalRankingPreference('enjoyment' as never)
  snoozeRankingPrompt(null)
  phone.set('decanti.how-was-it.v1', '["w1","w2"]')
}
const snapshot = () => Object.fromEntries([...phone].sort())
/** What the phone has of an account, by store: its own keys, and its entry in each shared one. */
function of(id: string) {
  const entry = (key: string) => (JSON.parse(phone.get(key) ?? '{}') as Record<string, unknown>)[id]
  return {
    keys: Object.entries(snapshot()).filter(([key]) => key.endsWith(id)),
    consent: entry('decanti.ai-scan-consent.v1'),
    inTheApp: consent.storedAiScanChoice(id),
    generation: entry('decanti.progress-generation.v1'),
    install: JSON.parse(phone.get('decanti.installSource.v1') ?? '{}').firstFor?.includes(id) ?? false,
    copy: (JSON.parse(phone.get('decanti.guest-carry-over.v1') ?? '[]') as { fromUserId: string }[]).filter((c) => c.fromUserId === id),
    slots: Object.entries(snapshot()).filter(([key, value]) => /pro-plan|friend-request|analytics/.test(key) && value.includes(id)),
  }
}
/** The app deletes A's account; `meanwhile` runs before the server answers. */
async function deleteA(meanwhile = () => {}, answer: Answer | Error = OK) {
  progress.setActiveProgressUser(A)
  deletion.answer = async () => {
    meanwhile()
    if (answer instanceof Error) return { data: null, error: answer }
    return answer
  }
  await deleteMyAccount({ login: 'email' })
  // The reminders are loaded when they are needed.
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 1))
}
const open = (...ids: (string | null)[]) => () => ids.forEach((id) => progress.setActiveProgressUser(id))
const noTraceOfA = () => assert.deepEqual([...phone].filter((pair) => pair.some((text) => text.includes(A))), [])

beforeEach(() => {
  for (const id of [A, B, C]) {
    consent.forgetAiScanChoice(id)
    installSource.forgetAccount(id)
  }
  progress.setActiveProgressUser(null)
  phone.clear()
  deletion.saved = null
  cancelled = 0
})

test('nobody else signed in: A’s data and the phone’s ownerless data go, C’s data and the device preferences stay', async () => {
  // Also with A's session over by then, and with A signed in again.
  for (const meanwhile of [open(), open(null), open(null, A)]) {
    phone.clear()
    fillPhone()
    fill(A)
    fill(C)
    own(A)
    const before = { c: of(C), device: DEVICE.map((key) => phone.get(key)) }
    assert.ok(before.c.keys.length >= 12 && before.c.consent && before.c.generation && before.c.install && before.c.copy.length === 1)
    cancelled = 0
    await deleteA(meanwhile)
    noTraceOfA()
    assert.equal(consent.storedAiScanChoice(A), null, 'in the running app too')
    assert.deepEqual({ c: of(C), device: DEVICE.map((key) => phone.get(key)) }, before)
    assert.deepEqual([...OWNERLESS, ...PLAN_KEYS].filter((key) => phone.has(key)), [])
    assert.equal(cancelled, 2, 'the reminders')
  }
})

test('stores with room for one account are cleared only when it is A’s', async () => {
  fill(A)
  fill(C)
  own(C)
  const before = of(C)
  await deleteA()
  noTraceOfA()
  // As the sign-out that follows a deletion does.
  resetAnalyticsUser(true)
  assert.equal(before.slots.length, 5)
  assert.deepEqual(of(C), before)
  assert.equal(loadSavedPro(C, false), true)
})

test('B signed in meanwhile, still open or not, a guest or not: only A’s data goes', async () => {
  const cases: [string, () => void][] = [
    ['open', open(B)],
    ['signed out first', open(null, B)],
    ['in and out again', open(B, null)],
    ['in and out, then A again', open(B, null, A)],
    // Signed in at that very moment: on the phone, and not on the screen yet.
    ['not on screen yet', () => void (deletion.saved = { id: B })],
  ]
  for (const [where, meanwhile] of cases) {
    phone.clear()
    fillPhone()
    for (const id of [A, B, C]) fill(id)
    own(B)
    // Signing in drops the badge and journey caches without an owner.
    const unkeyed = ['decanti.badge-tiers.v1', 'decanti.journey-completions.v1']
    for (const key of unkeyed) phone.delete(key)
    cancelled = 0
    deletion.saved = null
    const keep = () => ({ b: of(B), c: of(C), rest: Object.entries(snapshot()).filter(([key]) => [...OWNERLESS, ...DEVICE, ...PLAN_KEYS].includes(key)) })
    const before = keep()
    assert.equal(before.rest.length, OWNERLESS.length - unkeyed.length + DEVICE.length + PLAN_KEYS.length)
    await deleteA(meanwhile)
    noTraceOfA()
    assert.deepEqual(keep(), before, where)
    assert.equal(cancelled, 0, `${where}: reminders`)
  }
})

test('Pro without a record of whose it is counts as the phone’s', async () => {
  for (const [meanwhile, left] of [[open(), null], [open(B), 'active']] as const) {
    phone.clear()
    phone.set('decanti.pro.v1', 'active')
    await deleteA(meanwhile)
    assert.equal(phone.get('decanti.pro.v1') ?? null, left)
  }
})

test('a refused deletion and a lost answer change nothing', async (t) => {
  t.mock.method(console, 'error', () => {})
  for (const answer of [{ data: { error: 'No' }, error: null }, { data: null, error: null }, new TypeError('Failed to fetch')]) {
    for (const next of [[], [null], [B]]) {
      phone.clear()
      fillPhone()
      fill(A)
      fill(B)
      own(A)
      for (const key of ['decanti.badge-tiers.v1', 'decanti.journey-completions.v1']) phone.delete(key)
      const before = snapshot()
      await assert.rejects(deleteA(open(...next), answer))
      assert.deepEqual(snapshot(), before)
      assert.equal(cancelled, 0)
    }
  }
})

test('an offer hears which wines went with the guest, and another guest’s stay in it', async () => {
  carry.saveGuestCarryOver(A, [wine('of A')])
  carry.saveGuestCarryOver(C, [wine('of C')])
  const offered = carry.offerGuestCarryOver(B)!
  const heard: string[] = []
  const stop = carry.onGuestCopyForgotten((gone) => heard.push(...offered.filter(({ id }) => gone.has(id)).map(({ name }) => name)))
  await deleteA(open(B))
  stop()
  assert.deepEqual(heard, ['of A'])
  assert.deepEqual(carry.offerGuestCarryOver(B)!.map(({ name }) => name), ['of C'])
})

test('wines B tapped to add stay when A is deleted, with no trace of A, and the offer hears nothing (#946)', async () => {
  carry.saveGuestCarryOver(A, [wine('of A')])
  const offered = carry.offerGuestCarryOver(B)!
  carry.acceptGuestCarryOver(B, offered)
  let heard = 0
  const stop = carry.onGuestCopyForgotten(() => heard++)
  await deleteA(open(B))
  stop()
  assert.equal(heard, 0)
  noTraceOfA()
  carry.declineGuestCarryOver(B, offered)
  const relaunched: typeof carry = await import(`../src/lib/guestCarryOver?${'launch'}`)
  assert.deepEqual(relaunched.offerGuestCarryOver(B), offered)
})
