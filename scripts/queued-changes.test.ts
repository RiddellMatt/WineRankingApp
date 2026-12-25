/**
 * Changes made offline, sent by the app's real code and Supabase client to a
 * fake server (#452): a busy photo store never costs a wine, and one account's
 * change never goes out under another's sign-in.
 */
import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import { createServer } from 'vite'

const KEY = 'sb-fakeproj-auth-token'
const PHOTO = 'data:image/png;base64,iVBORw0KGgo='
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const W1 = '44444444-0000-4000-8000-000000000001'
const W2 = '44444444-0000-4000-8000-000000000002'
const session = (who: string) => {
  const expires_at = Math.floor(Date.now() / 1000) + 3600
  const access_token = ['{"alg":"HS256"}', JSON.stringify({ exp: expires_at, sub: who }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
  return { access_token, refresh_token: `${who}-token`, token_type: 'bearer', expires_in: 3600, expires_at, user: { id: who, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }
}

const store = new Map<string, string>()
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, { localStorage, document: page, BroadcastChannel: undefined, window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page }) })

type Answer = () => Response | Promise<Response>
let upload: Answer = () => Response.json({ Key: 'k', Id: 'i' })
/** What the wines table, and the photo store's other requests, answer. Null: as usual. */
let table: Answer | null = null
let photoList: Answer | null = null
let rpc: Answer | null = null
/** Every write to wines or photos, with whose token it carried. */
let writes: string[] = []
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const token = new Headers(init?.headers).get('authorization')?.split('.')[1]
  const who = token ? { [A]: 'A', [B]: 'B' }[(JSON.parse(Buffer.from(token, 'base64url').toString()) as { sub: string }).sub] : 'nobody'
  const photo = url.pathname.startsWith('/storage/v1/object/wine-photos/')
  if (url.pathname === '/storage/v1/object/wine-photos' && init?.method === 'DELETE') writes.push(`${who} DELETE photos`)
  if (photo || (url.pathname === '/rest/v1/wines' && init?.method !== 'GET')) writes.push(`${who} ${init?.method} ${photo ? 'photo' : 'wines'}`)
  if (photo) return upload()
  if (rpc && url.pathname.startsWith('/rest/v1/rpc/')) return rpc()
  if (table && url.pathname === '/rest/v1/wines') return table()
  if (photoList && url.pathname.startsWith('/storage/')) return photoList()
  if (url.pathname.startsWith('/storage/')) return Response.json([])
  if (url.pathname === '/auth/v1/token') return Response.json(session(B))
  return Response.json(url.pathname === '/rest/v1/wines' && init?.method === 'POST' ? null : [], { status: 200 })
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const load = async <T>(path: string) => (await vite.ssrLoadModule(path)) as T
const { upsertWine, deleteWine } = await load<typeof import('../src/lib/wineDb.ts')>('/src/lib/wineDb.ts')
const { getSupabase } = await load<typeof import('../src/lib/supabase.ts')>('/src/lib/supabase.ts')
const { isTemporaryFailure } = await load<typeof import('../src/lib/feedback.ts')>('/src/lib/feedback.ts')
const { flushOutbox, queueDelete, queueUpsert } = await load<typeof import('../src/lib/cellarSync.ts')>('/src/lib/cellarSync.ts')
const { SAVE_WAIT_MS, withTimeLimit } = await load<typeof import('../src/lib/timeLimit.ts')>('/src/lib/timeLimit.ts')
const { normalizeWine } = await load<typeof import('../src/lib/ranking.ts')>('/src/lib/ranking.ts')

const wine = (id: string, photos: string[] = []) => normalizeWine({ id, name: id, status: 'tried', photos })
/** Sends account A's queue as the app does. */
const sendAs = (userId: string, outbox: ReturnType<typeof queueUpsert>) =>
  flushOutbox(outbox, { upsert: (w) => upsertWine(userId, w), remove: (id) => deleteWine(userId, id), isTemporary: isTemporaryFailure })
const signedIn = (who: string) => void store.set(KEY, JSON.stringify(session(who)))

beforeEach(async () => {
  await getSupabase().auth.initialize()
  store.clear()
  upload = () => Response.json({ Key: 'k', Id: 'i' })
  table = null
  photoList = null
  rpc = null
  writes = []
  signedIn(A)
})

test('a wine with a photo waits while the photo store is busy, down or out of reach, and goes up once it answers (#452)', async () => {
  const outbox = queueUpsert([], wine(W1, [PHOTO]))
  const busy: Record<string, Answer> = {
    503: () => Response.json({ statusCode: '503', error: 'Service Unavailable', message: 'Service Unavailable' }, { status: 503 }),
    429: () => Response.json({ statusCode: '429', error: 'too_many_requests', message: 'Too many requests' }, { status: 429 }),
    500: () => Response.json({ statusCode: '500', error: 'Internal', message: 'Internal Server Error' }, { status: 500 }),
    'a 503 told as a 400': () => Response.json({ statusCode: '503', error: 'SlowDown', message: 'Please reduce your request rate' }, { status: 400 }),
    'a page from in between': () => new Response('<html>Bad gateway</html>', { status: 502 }),
    'a dropped request': () => { throw new TypeError('Load failed') },
  }
  for (const [name, answer] of Object.entries(busy)) {
    upload = answer
    const result = await sendAs(A, outbox)
    assert.deepEqual([result.remaining.length, result.rejected.length, result.saved.length], [1, 0, 0], name)
  }
  assert.ok(writes.every((write) => write === 'A POST photo'), 'the wine is never saved without its photo')
  upload = () => Response.json({ Key: 'k', Id: 'i' })
  const [{ wine: saved }] = (await sendAs(A, outbox)).saved
  assert.match(saved.photos![0]!, new RegExp(`/wine-photos/${A}/${W1}/`))
})

test('a photo the store really refuses is still an answer, not a wait (#452)', async () => {
  upload = () => Response.json({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' }, { status: 400 })
  const result = await sendAs(A, queueUpsert([], wine(W1, [PHOTO])))
  assert.deepEqual([result.remaining.length, result.rejected.length], [0, 1])
})

test("someone else signing in while a photo is on its way: nothing of A's goes out as B, and all of it stays queued (#452)", async () => {
  let answer = (_: Response) => {}
  let asked = () => {}
  const uploading = new Promise<void>((resolve) => { asked = resolve })
  upload = () => {
    asked()
    return new Promise((resolve) => { answer = resolve })
  }
  const outbox = queueDelete(queueUpsert([], wine(W1, [PHOTO]), undefined, 1), W2, 2)
  const sending = sendAs(A, outbox)
  await uploading
  await getSupabase().auth.signInWithPassword({ email: 'b@example.com', password: 'secret-b' })
  answer(Response.json({ Key: 'k', Id: 'i' }))
  const result = await sending
  assert.deepEqual(writes, ['A POST photo'])
  assert.deepEqual([result.remaining.length, result.rejected.length, result.saved.length], [2, 0, 0])

  // A delete would "succeed" on nothing and leave the queue.
  const removed = await sendAs(A, queueDelete([], W2))
  assert.deepEqual([removed.remaining.length, writes.length], [1, 1])

  // B's own go out as before, and A's once A is back.
  assert.equal((await sendAs(B, queueUpsert([], wine(W2)))).saved.length, 1)
  assert.equal(writes.at(-1), 'B POST wines')
  await getSupabase().auth.signOut({ scope: 'local' })
  signedIn(A)
  upload = () => Response.json({ Key: 'k', Id: 'i' })
  const back = await sendAs(A, outbox)
  assert.deepEqual([back.remaining.length, back.rejected.length, back.saved.length], [0, 0, 1])
  assert.deepEqual(writes.slice(-3), ['A POST photo', 'A POST wines', 'A DELETE wines'])
})

const never: Answer = () => new Promise(() => {})
/** Lets the requests under way settle, then moves the clock, a second at a time. */
async function pass(timers: { tick: (ms: number) => void }, ms: number) {
  for (let gone = 0; gone < ms; gone += 1000) {
    for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve))
    timers.tick(1000)
  }
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve))
}
const outcome = async <T>(sending: Promise<T>) => {
  const seen: { value?: T; error?: unknown } = {}
  await sending.then((value) => (seen.value = value), (error) => (seen.error = error))
  return seen
}

test('a removal nobody answers fails as a dropped connection after 12 seconds, so it is kept and sent again (#658)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  table = never
  const removing = outcome(deleteWine(A, W1))
  await pass(t.mock.timers, SAVE_WAIT_MS)
  const { error } = await removing
  assert.ok(isTemporaryFailure(error), String(error))
  assert.deepEqual(writes, ['A DELETE wines'])
})

test("a removal the account has taken is over, though its photos' clean-up is never answered (#658)", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  photoList = never
  const removing = outcome(deleteWine(A, W1))
  await pass(t.mock.timers, SAVE_WAIT_MS)
  assert.deepEqual(await removing, { value: undefined })
})

test('from the queue, several photos that each arrive get through, however long they take together, and one that never does ends (#580)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const send = (photos: string[]) =>
    outcome(withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(A, wine(W1, photos), undefined, { signal, waitAgain })))
  const photos = ['Cgo=', 'CgoA', 'CgoB'].map((end) => PHOTO.replace('Cgo=', end))
  upload = () => new Promise((resolve) => setTimeout(() => resolve(Response.json({ Key: 'k', Id: 'i' })), 10_000))
  const slow = send(photos)
  await pass(t.mock.timers, 31_000)
  assert.equal((await slow).value?.photos?.length, 3)
  assert.deepEqual(writes, ['A POST photo', 'A POST photo', 'A POST photo', 'A POST wines'])

  writes = []
  upload = never
  const stuck = send(photos)
  await pass(t.mock.timers, 31_000)
  assert.ok(isTemporaryFailure((await stuck).error))
  assert.deepEqual(writes, ['A POST photo'], 'given up, it takes no further step')
})

test('a photo store that never lists its files costs a save 4 seconds, and a list that comes later removes nothing (#580)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const save = () => outcome(withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(A, wine(W1), undefined, { signal, waitAgain })))
  const files = () => Response.json([{ name: 'left-over.jpg' }])
  photoList = files
  await save()
  assert.deepEqual(writes, ['A DELETE photos', 'A POST wines'], 'as usual, a file no longer used goes')

  writes = []
  photoList = () => new Promise((resolve) => setTimeout(() => resolve(files()), 6000))
  const saving = save()
  await pass(t.mock.timers, 5000)
  assert.equal((await saving).value?.id, W1)
  await pass(t.mock.timers, 5000)
  assert.deepEqual(writes, ['A POST wines'], 'by then a newer save may use what the list has')
})

test('nothing answers at all: a save still ends after 12 seconds, not after those and the clean-up (#580)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  photoList = never
  rpc = never
  const saving = outcome(withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(A, wine(W1), undefined, { signal, waitAgain })))
  await pass(t.mock.timers, SAVE_WAIT_MS)
  assert.ok(isTemporaryFailure((await saving).error))
  assert.deepEqual(writes, [])
})

test('from the queue, a tiny photo answered after 14 seconds and 300 kB at 3 kB a second both get through (#580)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [bytes, seconds] of [[300, 14], [300_000, 100]] as const) {
    writes = []
    upload = () => new Promise((resolve) => setTimeout(() => resolve(Response.json({ Key: 'k', Id: 'i' })), seconds * 1000))
    const photo = `data:image/jpeg;base64,${Buffer.alloc(bytes).toString('base64')}`
    const sending = outcome(withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(A, wine(W1, [photo]), undefined, { signal, waitAgain })))
    await pass(t.mock.timers, (seconds + 1) * 1000)
    assert.equal((await sending).value?.photos?.length, 1, `${bytes} bytes`)
    assert.deepEqual(writes, ['A POST photo', 'A POST wines'])
  }
})
