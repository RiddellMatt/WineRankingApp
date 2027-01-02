import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { createServer } from 'vite'

// #957: a free scan the app couldn't show is asked for again until the server has
// answered. The screens are walked in scripts/harness/checks/scan-given-back*.mjs.

const store = new Map<string, string>()
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
const phone = { onLine: true }
Object.assign(globalThis, { localStorage })
Object.defineProperty(globalThis, 'navigator', { value: phone, configurable: true })

const events: { name: string; props: Record<string, unknown> }[] = []
/** What `return_scan` answers, in order; the last one goes on. A function is called with the id. */
let answers: unknown[] = []
let asked: string[] = []
let signedIn: { id: string; is_anonymous: boolean } | null = null
/** Counted scans on the server. */
let used = 0
Object.assign(globalThis, {
  returnEvents: events,
  fakeSupabase: {
    auth: { getSession: async () => ({ data: { session: signedIn && { user: signedIn } } }) },
    rpc: (name: string, { scan_id }: { scan_id: string }) => ({
      abortSignal: async () => {
        assert.equal(name, 'return_scan')
        asked.push(scan_id)
        const answer = await (answers.length > 1 ? answers.shift() : answers[0])
        if (answer instanceof Error) return { data: null, error: answer }
        if (answer === 'returned') used--
        return { data: answer, error: null }
      },
    }),
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: async () => ({ count: table === 'menu_scan_usage' ? used : 0, error: null }),
          maybeSingle: async () => ({ data: { bonus_menu_scans: 0 }, error: null }),
        }),
      }),
    }),
  },
})

const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
  plugins: [{
    name: 'fakes',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/src/lib/supabase.ts')) return 'export const getSupabase = () => globalThis.fakeSupabase'
      if (id.endsWith('/src/lib/aiScanRequest.ts')) return "export const buildAiScanInvokeBody = async () => ({ mimeType: 'image/jpeg', storagePath: 'x' })"
      if (id.endsWith('/src/lib/invokeEdgeFunction.ts')) return 'export const invokeEdgeFunction = (...args) => globalThis.fakeInvoke(...args)'
      if (id.endsWith('/src/lib/analytics.ts')) return 'export const track = (event) => void globalThis.returnEvents.push(event)'
      return null
    },
  }],
})
after(() => vite.close())

/** The app opened afresh: only what was saved is still there. */
async function open() {
  vite.moduleGraph.invalidateAll()
  const returns = (await vite.ssrLoadModule('/src/lib/scanReturns.ts')) as typeof import('../src/lib/scanReturns.ts')
  const count = (await vite.ssrLoadModule('/src/lib/freeScans.ts')) as typeof import('../src/lib/freeScans.ts')
  return { ...returns, ...count }
}
const scan = (id = 'one') => ({ id, kind: 'menu' as const, reason: 'app_error' })
const kept = (user = 'ann') => JSON.parse(store.get(`decanti.scan-returns.v1.${user}`) ?? '[]') as { id: string; none?: boolean }[]
const results = () => events.map(({ props }) => [props.result, props.late])
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

const warn = console.warn
after(() => void (console.warn = warn))
beforeEach(() => {
  console.warn = () => {}
  store.clear()
  events.length = 0
  answers = ['returned']
  asked = []
  signedIn = { id: 'ann', is_anonymous: true }
  used = 1
  phone.onLine = true
})

test('given back at once: the count is what it was before the scan, and nothing is kept', async () => {
  const app = await open()
  app.setFreeScansLeft('ann', 1)
  assert.equal(await app.giveBackScan('ann', scan(), 2), true)
  assert.equal(app.freeScansLeft('ann'), 2)
  await settle()
  assert.equal(app.freeScansLeft('ann'), 2, 'and the server agrees')
  assert.deepEqual([kept(), asked], [[], ['one']])
  assert.deepEqual(events, [{ name: 'scan_returned', props: { kind: 'menu', reason: 'app_error', result: 'returned', late: false } }])
})

test('a scan that did not count anyway is certain too', async () => {
  answers = ['already']
  used = 0
  const app = await open()
  assert.equal(await app.giveBackScan('ann', scan(), 2), true)
  assert.deepEqual([kept(), results()], [[], [['already', false]]])
})

test('at the cap the card gets the real count, no promise, and nothing is asked again', async () => {
  answers = ['cap']
  used = 2
  const app = await open()
  app.setFreeScansLeft('ann', 1)
  assert.equal(await app.giveBackScan('ann', scan(), 1), false)
  assert.equal(app.freeScansLeft('ann'), 0)
  assert.deepEqual([kept(), app.scanReturnsWaiting('ann')], [[], false])
})

test('offline nothing is asked; the scan is kept for its account and asked for after a restart', async () => {
  phone.onLine = false
  const first = await open()
  assert.equal(await first.giveBackScan('ann', scan(), 2), false)
  await first.retryScanReturns('ann')
  assert.deepEqual([asked, results(), kept().length, first.scanReturnsWaiting('ann')], [[], [], 1, false])

  const app = await open()
  app.setFreeScansLeft('ann', 1)
  phone.onLine = true
  assert.deepEqual([app.scanReturnsWaiting('ann'), app.scanReturnsWaiting('ben'), app.scanReturnsWaiting(null)], [true, false, false])
  await app.retryScanReturns('ben')
  assert.deepEqual(asked, [])
  await app.retryScanReturns('ann')
  assert.deepEqual([asked, results(), kept(), app.freeScansLeft('ann')], [['one'], [['returned', true]], [], 2])
})

test("another account signed in: this one's scan is not asked for, and stays", async () => {
  signedIn = { id: 'ben', is_anonymous: false }
  const app = await open()
  assert.equal(await app.giveBackScan('ann', scan(), 2), false)
  assert.deepEqual([asked, events, kept().length], [[], [], 1])
})

test('a failed ask is reported once and tried again until it is answered', async () => {
  answers = [new Error('down'), new Error('down'), 'something else', 'returned']
  const app = await open()
  assert.equal(await app.giveBackScan('ann', scan(), 2), false)
  for (let n = 0; n < 2; n++) await app.retryScanReturns('ann')
  assert.deepEqual([kept().length, results()], [1, [['failed', false]]])
  await app.retryScanReturns('ann')
  await app.retryScanReturns('ann')
  assert.deepEqual([kept(), asked.length, results()], [[], 4, [['failed', false], ['returned', true]]])
})

test('none is asked once more at the next launch, then dropped', async () => {
  answers = ['none']
  const app = await open()
  assert.equal(await app.giveBackScan('ann', scan(), 2), false)
  await app.retryScanReturns('ann')
  assert.deepEqual([asked.length, app.scanReturnsWaiting('ann'), kept().length], [1, false, 1], 'not again before a restart')
  const next = await open()
  await next.retryScanReturns('ann')
  assert.deepEqual([asked.length, kept(), results()], [2, [], [['none', false], ['none', true]]])
})

test('a scan that is being asked for is not asked for twice at once', async () => {
  let answer = (_: string) => {}
  answers = [new Promise<string>((resolve) => (answer = resolve))]
  const app = await open()
  const first = app.giveBackScan('ann', scan(), 2)
  await settle()
  const again = [app.retryScanReturns('ann'), app.retryScanReturns('ann')]
  await settle()
  answer('returned')
  assert.equal(await first, true)
  await Promise.all(again)
  assert.deepEqual([asked.length, results()], [1, [['returned', false]]])
})

test('an answer after the wait gives no line, and still puts the count right', async (t) => {
  let answer = (_: string) => {}
  answers = [new Promise<string>((resolve) => (answer = resolve))]
  const app = await open()
  app.setFreeScansLeft('ann', 1)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const given = app.giveBackScan('ann', scan(), 2)
  const before = app.settleScanReturns('ann')
  for (let n = 0; n < 20; n++) await Promise.resolve()
  t.mock.timers.tick(app.RETURN_WAIT_MS)
  assert.equal(await given, false)
  await before
  assert.deepEqual([app.freeScansLeft('ann'), kept().length], [1, 1])
  t.mock.timers.reset()
  answer('returned')
  await settle()
  assert.deepEqual([app.freeScansLeft('ann'), kept()], [2, []])
})

/** An answer that comes when it is given. */
function later() {
  const held = Promise.withResolvers<unknown>()
  answers = [held.promise, 'returned']
  return held.resolve
}

test('the signal drops and returns while an ask is out: once that one fails, it is asked again', async () => {
  const answer = later()
  const app = await open()
  app.setFreeScansLeft('ann', 1)
  const given = app.giveBackScan('ann', scan(), 2)
  await settle()
  // Two events for one reconnect: `online`, and the app coming back.
  const back = [app.retryScanReturns('ann'), app.retryScanReturns('ann')]
  await settle()
  answer(new Error('the old connection'))
  assert.equal(await given, false)
  await Promise.all(back)
  assert.deepEqual([asked, kept(), app.freeScansLeft('ann')], [['one', 'one'], [], 2])
  assert.deepEqual(results(), [['failed', false], ['returned', true]])
})

test('an ask that fails is not repeated by itself, nor while there is no signal', async () => {
  const answer = later()
  const app = await open()
  const given = app.giveBackScan('ann', scan(), 2)
  await settle()
  const back = app.retryScanReturns('ann')
  phone.onLine = false
  answer(new Error('down'))
  await Promise.all([given, back])
  assert.deepEqual([asked.length, kept().length], [1, 1])
  phone.onLine = true
  answers = [new Error('down')]
  await app.retryScanReturns('ann')
  assert.deepEqual([asked.length, kept().length], [2, 1])
})

test("after an account switch the new account never sees the old one's count", async () => {
  const answer = later()
  const app = await open()
  app.setFreeScansLeft('ann', 4)
  const given = app.giveBackScan('ann', scan(), 5)
  await settle()
  signedIn = { id: 'ben', is_anonymous: false }
  assert.equal(app.freeScansLeft('ben'), null, 'not known yet')
  app.setFreeScansLeft('ben', 0)
  answer('returned')
  await given
  await settle()
  assert.deepEqual([app.freeScansLeft('ben'), app.freeScansLeft('ann')], [0, 5])
})

test('a count that was not known before the scan is read, not guessed', async () => {
  used = 2
  const app = await open()
  assert.equal(app.freeScansLeft('ann'), null)
  assert.equal(await app.giveBackScan('ann', scan(), null), true)
  assert.equal(app.freeScansLeft('ann'), 1)
})

test('several waiting are asked for together, and damaged storage is nothing waiting', async () => {
  used = 2
  store.set('decanti.scan-returns.v1.ann', JSON.stringify([scan('one'), null, { id: 7 }, scan('two')]))
  const app = await open()
  await app.retryScanReturns('ann')
  assert.deepEqual([asked, kept(), app.freeScansLeft('ann')], [['one', 'two'], [], 2])
  store.set('decanti.scan-returns.v1.ann', '{')
  assert.equal(app.scanReturnsWaiting('ann'), false)
})

test('a count read earlier never replaces a later one', async () => {
  const app = await open()
  const { fakeSupabase } = globalThis as unknown as { fakeSupabase: { auth: object; from: unknown } }
  const from = fakeSupabase.from
  const slow = Promise.withResolvers<void>()
  const answer = (count: number, wait?: Promise<void>) => () => ({
    select: () => ({ eq: () => ({ eq: async () => (await wait, { count, error: null }), maybeSingle: async () => ({ data: null, error: null }) }) }),
  })
  fakeSupabase.from = answer(1, slow.promise)
  const early = app.refreshFreeScansLeft('ann', true)
  fakeSupabase.from = answer(0)
  await app.refreshFreeScansLeft('ann', true)
  slow.resolve()
  await early
  fakeSupabase.from = from
  assert.equal(app.freeScansLeft('ann'), 2)
})

test("a guest's 0 is not kept once the account is saved, even when the new count can't be read (#1070)", async () => {
  const { fakeSupabase } = globalThis as unknown as { fakeSupabase: { from: unknown } }
  const from = fakeSupabase.from
  const down = async () => ({ count: null, data: null, error: new Error('down') })
  const failing = () => ({ select: () => ({ eq: () => ({ eq: down, maybeSingle: down, then: (done: (answer: unknown) => void) => void down().then(done) }) }) })
  try {
    const app = await open()
    used = 2
    await app.refreshFreeScansLeft('ann', true)
    assert.equal(app.freeScansLeft('ann'), 0)
    fakeSupabase.from = failing
    await app.refreshFreeScansLeft('ann', true)
    assert.equal(app.freeScansLeft('ann'), 0, 'still a guest: the last known count stands')
    // A guest's count asked for before the save, and answered after it.
    fakeSupabase.from = from
    const late = app.refreshFreeScansLeft('ann', true)
    fakeSupabase.from = failing
    const saved = app.refreshFreeScansLeft('ann', false)
    assert.equal(app.freeScansLeft('ann'), null, 'at once')
    await Promise.all([late, saved])
    assert.equal(app.freeScansLeft('ann'), null)
    fakeSupabase.from = from
    await app.refreshFreeScansLeft('ann', false)
    assert.equal(app.freeScansLeft('ann'), 3)
    used = 5
    await app.refreshFreeScansLeft('ann', false)
    fakeSupabase.from = failing
    await app.refreshFreeScansLeft('ann', false)
    assert.equal(app.freeScansLeft('ann'), 0, "a saved account's own 0 stands")
  } finally {
    fakeSupabase.from = from
  }
})

type Failed = { code?: string; lost: boolean; unreadable?: { remaining?: number } }
/** What a menu and a label scan make of this answer from the function, and the bodies sent. */
async function scanned(answer: { data?: unknown; error?: () => Error }) {
  const bodies: unknown[] = []
  Object.assign(globalThis, { fakeInvoke: async (_name: string, body: unknown) => (bodies.push(body), { data: answer.data ?? null, error: answer.error?.() ?? null }) })
  const menu = (await vite.ssrLoadModule('/src/lib/menuScanApi.ts')) as typeof import('../src/lib/menuScanApi.ts')
  const label = (await vite.ssrLoadModule('/src/lib/labelScanApi.ts')) as typeof import('../src/lib/labelScanApi.ts')
  const failure = (err: Failed) => ({ code: err.code, lost: err.lost, unreadable: err.unreadable })
  const got = [await menu.scanMenuWithAi({} as File, 'shelf', undefined, 'one').catch(failure), await label.scanLabelWithAi({} as File, undefined, 'one').catch(failure)]
  assert.deepEqual(bodies.map((body) => (body as { scanId: string }).scanId), ['one', 'one'], 'the id goes with the request')
  return got
}
const http = (status: number, body: string) => () => new FunctionsHttpError(new Response(body, { status }))

test('no answer, or a gateway instead of the function, may have been counted', async () => {
  for (const [error, code] of [
    [() => new FunctionsFetchError(new Error('lost')), 'network_error'],
    [http(504, '<html>Gateway Timeout</html>'), undefined],
    [http(546, '{"code":"WORKER_LIMIT","message":"x"}'), undefined],
    [() => new SyntaxError('Unexpected end of JSON input'), undefined],
  ] as const) {
    for (const got of await scanned({ error })) assert.deepEqual(got, { code, lost: true, unreadable: undefined })
  }
})

test("the function's own errors are not asked about: it has released the scan, or refused it", async () => {
  for (const code of ['pro_required', 'rate_limited', 'upstream_error', 'bad_request', 'server_error']) {
    const error = http(500, JSON.stringify({ error: 'x', code }))
    for (const got of await scanned({ error })) assert.deepEqual(got, { code, lost: false, unreadable: undefined })
  }
})

test('criterion 5: an answer without wines or a label is unreadable, and says what the server has left', async () => {
  for (const data of [{}, 'OK', null, { wines: { length: 1 }, label: 'x', remaining: 3 }, { wines: null, label: null, remaining: 3 }]) {
    const remaining = (data as { remaining?: number } | null)?.remaining
    for (const got of await scanned({ data })) assert.deepEqual(got, { code: 'unreadable', lost: false, unreadable: { remaining } })
  }
  const [menu, label] = await scanned({ data: { wines: [], label: {}, remaining: 3 } })
  assert.deepEqual([(menu as { wines: unknown }).wines, (label as { remaining: number }).remaining], [[], 3], 'no wines and an empty label are answers')
})

test('after a failed scan the count is read again, and the card waits only when it would say none are left', async () => {
  const app = await open()
  signedIn = { id: 'ann', is_anonymous: false }
  // Read while the server held the scan; it has since released it.
  app.setFreeScansLeft('ann', 0)
  used = 4
  await app.recountScans('ann')
  assert.equal(app.freeScansLeft('ann'), 1)
  // It stays counted: nothing is claimed.
  app.setFreeScansLeft('ann', 0)
  used = 5
  await app.recountScans('ann')
  assert.equal(app.freeScansLeft('ann'), 0)
})
