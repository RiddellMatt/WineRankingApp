/**
 * A free account past the cap can still change the wines it has (#581). The app's
 * real code and Supabase client, against a fake server that refuses the upsert.
 */
import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import { createServer } from 'vite'

const A = '11111111-1111-4111-8111-111111111111'
const W1 = '44444444-0000-4000-8000-000000000001'
const W2 = '44444444-0000-4000-8000-000000000002'
const expires_at = Math.floor(Date.now() / 1000) + 3600
const access_token = ['{"alg":"HS256"}', JSON.stringify({ exp: expires_at, sub: A }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
const session = { access_token, refresh_token: 'a-token', token_type: 'bearer', expires_in: 3600, expires_at, user: { id: A, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }

const store = new Map<string, string>([['sb-fakeproj-auth-token', JSON.stringify(session)]])
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, { localStorage, document: page, BroadcastChannel: undefined, window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page }) })

type Answer = () => Response | Promise<Response>
interface Write { method: string; query: Record<string, string>; body: Record<string, unknown>; signal: AbortSignal | null | undefined }
const full: Answer = () => Response.json({ code: '23514', message: 'Free cellar is full.', details: null, hint: null }, { status: 400 })
const stored: Answer = () => Response.json([{ id: W1 }])
const notStored: Answer = () => Response.json([])
let upsert: Answer
let update: Answer
let writes: Write[] = []
const methods = () => writes.map((write) => write.method)
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (url.pathname !== '/rest/v1/wines' || !init?.method || init.method === 'GET') return Response.json([])
  writes.push({ method: init.method, query: Object.fromEntries(url.searchParams), body: JSON.parse(String(init.body)) as Record<string, unknown>, signal: init.signal })
  return init.method === 'PATCH' ? update() : upsert()
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const load = async <T>(path: string) => (await vite.ssrLoadModule(path)) as T
const { upsertWine } = await load<typeof import('../src/lib/wineDb.ts')>('/src/lib/wineDb.ts')
const { isFreeCellarFullError } = await load<typeof import('../src/lib/cellarLimits.ts')>('/src/lib/cellarLimits.ts')
const { isTemporaryFailure } = await load<typeof import('../src/lib/feedback.ts')>('/src/lib/feedback.ts')
const { flushOutbox, queueUpsert } = await load<typeof import('../src/lib/cellarSync.ts')>('/src/lib/cellarSync.ts')
const { SAVE_WAIT_MS, withTimeLimit } = await load<typeof import('../src/lib/timeLimit.ts')>('/src/lib/timeLimit.ts')
const { normalizeWine } = await load<typeof import('../src/lib/ranking.ts')>('/src/lib/ranking.ts')

const wine = (id = W1) => normalizeWine({ id, name: 'Barolo', notes: 'changed', status: 'tried' })
const sendQueue = (outbox: ReturnType<typeof queueUpsert>) =>
  flushOutbox(outbox, { upsert: (w) => upsertWine(A, w), remove: async () => {}, isTemporary: isTemporaryFailure })

beforeEach(() => {
  upsert = full
  update = stored
  writes = []
})

test('an edit the full cellar refuses is sent again as an update of the same row, and saves', async () => {
  const saved = await upsertWine(A, wine())
  assert.equal(saved.notes, 'changed')
  assert.deepEqual(methods(), ['POST', 'PATCH'])
  assert.deepEqual(writes[1]!.body, writes[0]!.body, 'the same row')
})

test('the update names the wine and its owner, and carries the abort signal', async () => {
  const { signal } = new AbortController()
  await upsertWine(A, wine(), undefined, { signal })
  assert.deepEqual(writes[1]!.query, { id: `eq.${W1}`, user_id: `eq.${A}`, select: 'id' })
  assert.equal(writes[1]!.signal, signal)
})

test('a new wine is still refused: no row to update, and the original refusal', async () => {
  update = notStored
  await assert.rejects(upsertWine(A, wine()), (error: unknown) => isFreeCellarFullError(error) && (error as { status?: number }).status === 400)
  assert.deepEqual(methods(), ['POST', 'PATCH'])
})

test('a wishlist wine marked as tried is still refused: the update is told the cellar is full too', async () => {
  update = full
  await assert.rejects(upsertWine(A, wine()), isFreeCellarFullError)
})

test("an update that fails passes its own error on, and a busy server's or a dropped connection's is tried again later", async () => {
  update = () => Response.json({ code: '23502', message: 'null value in column' }, { status: 400 })
  await assert.rejects(upsertWine(A, wine()), (error: unknown) => (error as Error).message === 'null value in column' && !isTemporaryFailure(error))
  const passing: Record<string, Answer> = {
    500: () => Response.json({ message: 'Internal Server Error' }, { status: 500 }),
    503: () => Response.json({ message: 'Service Unavailable' }, { status: 503 }),
    dropped: () => { throw new TypeError('Failed to fetch') },
  }
  for (const [name, answer] of Object.entries(passing)) {
    update = answer
    await assert.rejects(upsertWine(A, wine()), (error: unknown) => isTemporaryFailure(error) && !isFreeCellarFullError(error), name)
    const queued = await sendQueue(queueUpsert([], wine()))
    assert.deepEqual([queued.remaining.length, queued.rejected.length, queued.saved.length], [1, 0, 0], `${name}: stays queued`)
  }
})

test('a save that succeeds, or fails for another reason, sends no update', async () => {
  upsert = () => new Response(null, { status: 201 })
  await upsertWine(A, wine())
  assert.deepEqual(methods(), ['POST'])
  for (const [status, message] of [[400, 'new row violates check constraint'], [503, 'Service Unavailable']] as const) {
    writes = []
    upsert = () => Response.json({ message }, { status })
    await assert.rejects(upsertWine(A, wine()), { message })
    assert.deepEqual(methods(), ['POST'], message)
  }
})

test('from the queue, an edit leaves it as saved and a new wine is dropped as refused', async () => {
  update = () => (writes.at(-1)!.query.id === `eq.${W1}` ? stored() : notStored())
  const result = await sendQueue(queueUpsert(queueUpsert([], wine(W1), undefined, 1), wine(W2), undefined, 2))
  assert.deepEqual(result.saved.map((entry) => entry.queuedId), [W1])
  assert.deepEqual(result.rejected.map(({ error }) => isFreeCellarFullError(error)), [true])
  assert.deepEqual(result.remaining, [])
})

test('given up while the refusal was on its way: no update follows', async () => {
  const abort = new AbortController()
  upsert = () => {
    abort.abort()
    return full()
  }
  await assert.rejects(upsertWine(A, wine(), undefined, { signal: abort.signal }), isTemporaryFailure)
  assert.deepEqual(methods(), ['POST'])
})

test('from the queue, the update gets its own 12 seconds, and one never answered ends as a dropped connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pass = async (ms: number) => {
    for (let gone = 0; gone <= ms; gone += 1000) {
      for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve))
      if (gone < ms) t.mock.timers.tick(1000)
    }
  }
  const send = () => withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(A, wine(), undefined, { signal, waitAgain })).then(() => 'saved', (error: unknown) => error)
  const after8 = (answer: Answer): Answer => () => new Promise((resolve) => setTimeout(() => resolve(answer()), 8000))
  upsert = after8(full)
  update = after8(stored)
  const slow = send()
  await pass(17_000)
  assert.equal(await slow, 'saved')
  update = () => new Promise(() => {})
  const silent = send()
  await pass(21_000)
  assert.ok(isTemporaryFailure(await silent))
})
