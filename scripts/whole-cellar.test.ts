// A cellar larger than the server's row limit loads whole, or not at all (#900).
// The app's own reads, against a table that answers as PostgREST does.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const USER = '11111111-1111-4111-8111-111111111111'
const expires_at = Math.floor(Date.now() / 1000) + 3600
const access_token = [{ alg: 'HS256' }, { exp: expires_at, sub: USER }, 'sig'].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')
const session = { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user: { id: USER, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }
const store = new Map([['sb-fakeproj-auth-token', JSON.stringify(session)]])
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, { localStorage, document: page, BroadcastChannel: undefined, window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page }) })

interface Row { id: string; user_id: string; name: string; status: string; added_at: number; [column: string]: unknown }
const uuid = (n: number) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
/** Ids are in no relation to when a wine was added, as real ones are. */
const row = (n: number): Row => ({ id: uuid((n * 7919) % 1_000_003), user_id: USER, name: `Wine ${n}`, winery: 'W', vintage: 2020, type: 'Red', region: '', rating: 8, rating_scale: 10, status: 'tried', added_at: 1_700_000_000_000 + n })

let table: Row[] = []
/** The most rows the server gives in one answer, whatever is asked. */
let maxRows = 1000
let sendsCount = true
let requests = 0
/** Runs before request `n` is answered. What it returns is the answer. */
let before: (n: number) => Response | void = () => {}

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (url.pathname === '/auth/v1/token') return Response.json(session)
  assert.equal(url.pathname, '/rest/v1/wines')
  const given = before(++requests)
  if (given) return given
  const asked = url.searchParams
  const known = new Set(['select', 'user_id', 'id', 'order', 'limit', 'offset'])
  assert.deepEqual([...asked.keys()].filter((key) => !known.has(key)), [], 'the table here knows what is asked')
  const after = asked.get('id')?.replace(/^gt\./, '') ?? ''
  const [column = 'id', way] = (asked.get('order') ?? 'id.asc').split('.') as [string, string]
  const matching = table
    .filter((r) => `eq.${r.user_id}` === asked.get('user_id') && r.id > after)
    .sort((a, b) => (a[column]! < b[column]! ? -1 : 1) * (way === 'desc' ? -1 : 1))
  const from = Number(asked.get('offset') ?? 0)
  const rows = matching.slice(from, from + Math.min(Number(asked.get('limit') ?? maxRows), maxRows))
  const counts = sendsCount && new Headers(init?.headers).get('prefer')?.includes('count=exact')
  return Response.json(rows, { headers: { 'content-range': `${rows.length ? `${from}-${from + rows.length - 1}` : '*'}/${counts ? matching.length : '*'}` } })
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const { fetchWines, fetchCellarWines } = (await vite.ssrLoadModule('/src/lib/wineDb.ts')) as typeof import('../src/lib/wineDb.ts')
const reads = { 'the cellar': fetchWines, 'the comparison with an import': fetchCellarWines }

const cellar = (size: number) => Array.from({ length: size }, (_, n) => row(n))
const names = (wines: { name: string }[]) => wines.map((wine) => wine.name).sort()

beforeEach(() => {
  table = []
  maxRows = 1000
  sendsCount = true
  requests = 0
  before = () => {}
})

test('all 2,500 wines come from a server that stops at 1,000, each once and newest first', async () => {
  table = cellar(2500)
  const wines = await fetchWines(USER)
  assert.deepEqual(wines.map((wine) => wine.name), Array.from({ length: 2500 }, (_, n) => `Wine ${2499 - n}`))
  assert.equal(requests, 3)
  assert.deepEqual(names(await fetchCellarWines(USER)), names(table))
})

test('a cellar of up to 1,000 takes one request, and no size asks for one too many', async () => {
  for (const [what, read] of Object.entries(reads)) {
    for (const [size, expected] of [[0, 1], [19, 1], [999, 1], [1000, 1], [1001, 2], [2000, 2], [5000, 5]] as const) {
      table = cellar(size)
      requests = 0
      assert.deepEqual([(await read(USER)).length, requests], [size, expected], `${what}: ${size}`)
    }
  }
})

test('a server with a smaller limit, or one that leaves out how many there are, gives them all too', async () => {
  table = cellar(1300)
  maxRows = 300
  assert.deepEqual(names(await fetchWines(USER)), names(table))
  maxRows = 1000
  sendsCount = false
  for (const size of [0, 1000, 1300, 2000]) {
    table = cellar(size)
    assert.deepEqual(names(await fetchWines(USER)), names(table), `${size}, no count`)
  }
})

test('a later page that fails, or comes back empty, fails the load: never a shorter cellar', async (t) => {
  // The client asks again after a 503 or a dropped connection, some seconds later: no need to wait here.
  const { setTimeout: wait } = globalThis
  t.mock.method(globalThis, 'setTimeout', (run: () => void, ms = 0) => wait(run, ms < 10_000 ? 0 : ms))
  const bad: Record<string, () => Response> = {
    'a 503': () => Response.json({ message: 'busy' }, { status: 503 }),
    'a 500': () => Response.json({ code: 'XX000', message: 'down' }, { status: 500 }),
    'a timeout in the database': () => Response.json({ code: '57014', message: 'canceling statement due to statement timeout' }, { status: 500 }),
    'a dropped connection': () => { throw new TypeError('Failed to fetch') },
    "nothing, as under someone else's sign-in": () => Response.json([], { headers: { 'content-range': '*/0' } }),
  }
  table = cellar(2500)
  for (const [what, read] of Object.entries(reads)) {
    for (const [name, answer] of Object.entries(bad)) {
      for (const page of [2, 3]) {
        requests = 0
        // From that page on, so a retry by the client doesn't hide it.
        before = (n) => (n >= page ? answer() : undefined)
        await assert.rejects(read(USER), `${what}: ${name} on page ${page}`)
      }
    }
  }
})

test('a token that runs out between two pages: the read starts over, and no wine comes twice', async () => {
  table = cellar(2500)
  before = (n) => (n === 2 ? Response.json({ code: 'PGRST303', message: 'JWT expired' }, { status: 401 }) : undefined)
  assert.deepEqual(names(await fetchWines(USER)), names(table))
})

test('wines added and removed on another phone between two pages: none of the others is missing or doubled', async () => {
  for (const [what, read] of Object.entries(reads)) {
    table = cellar(2500)
    const there = names(table)
    const byId = [...table].sort((a, b) => (a.id < b.id ? -1 : 1))
    // Two already read, one still to come.
    const removed = [byId[3]!, byId[500]!, byId[1700]!]
    const added = [{ ...row(9001), name: 'New, early id', id: uuid(1) }, { ...row(9002), name: 'New, late id', id: uuid(0xffffff) }]
    requests = 0
    before = (n) => {
      if (n === 2) table = [...table.filter((r) => !removed.includes(r)), ...added]
    }
    const got = names(await read(USER))
    assert.equal(new Set(got).size, got.length, `${what}: one came twice`)
    const gone = new Set(removed.map((r) => r.name))
    assert.deepEqual(got.filter((name) => !gone.has(name) && !name.startsWith('New')), there.filter((name) => !gone.has(name)), `${what}: one is missing`)
    // As with a single request: what changed after its page was read shows at the next load.
    assert.deepEqual([got.includes('New, early id'), got.includes('New, late id'), got.includes(removed[2]!.name)], [false, true, false], what)
    before = () => {}
    assert.deepEqual(names(await read(USER)), names(table), `${what}: the next load has it all`)
  }
})

test('an edit between two pages, even of when a wine was added, moves nothing', async () => {
  table = cellar(2500)
  before = (n) => {
    if (n === 2) table = table.map((r, i) => (i % 3 ? r : { ...r, added_at: 1_800_000_000_000 - i }))
  }
  assert.deepEqual(names(await fetchWines(USER)), names(table))
})
