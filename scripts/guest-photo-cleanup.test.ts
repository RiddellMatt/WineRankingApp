import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { createServer } from 'vite'

/**
 * Issue #947: delete-account and the daily clean-scan-uploads remove the photo
 * files the database lists, and nothing that goes wrong there stops a deletion
 * or the rest of the daily job. Which files are listed is checked in
 * guest-photo-moves-database.test.ts. Runs the real functions in Node, with
 * Deno, the Supabase client and PostHog swapped for in-memory fakes.
 */

type Handler = (req: Request) => Promise<Response>
const UID = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const SECRET = 'test-secret'
const FILES = ['a/b/1.jpg', 'a/b/2.jpg']
/** The holds for reports are tested in report-holds-database.test.ts. This database doesn't have them. */
const MISSING = { data: null, error: { code: 'PGRST202', message: 'no such function' } }

const g = globalThis as Record<string, unknown>
let handler: Handler
/** What happened, in order. */
let happened: string[]
let reports: string[]
/** What leftover_guests answers (#1030). Unless a test sets it, the database doesn't have it. */
let leftover: (args: { for_guest: string | null }) => unknown
let listed: (args: { for_account: string | null }) => Promise<unknown> | unknown
let removes: () => unknown
let deleteUser: () => unknown
let scansFail: boolean
const env: Record<string, string | undefined> = {
  SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SECRET_KEYS: '{"default":"s"}', SUPABASE_PUBLISHABLE_KEYS: '{"default":"p"}', PUSH_DISPATCH_SECRET: SECRET, POSTHOG_KEY: 'phc',
}
g.Deno = { env: { get: (key: string) => env[key] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = () => ({
  auth: {
    getUser: async () => ({ data: { user: { id: UID, identities: [], app_metadata: {} } }, error: null }),
    admin: { signOut: async () => ({ error: null }), deleteUser: async (who: string) => (happened.push(who === UID ? 'account' : `guest ${who}`), deleteUser()) },
  },
  rpc: async (name: string, args: { for_account: string | null; for_guest: string | null }) => name === 'leftover_guests' ? leftover(args) : name.startsWith('report_hold_') ? MISSING : (happened.push(`${name} ${args.for_account}`), listed(args)),
  storage: {
    from: (bucket: string) => ({
      list: async () => (scansFail && bucket === 'ai-scan-uploads' ? { data: null, error: new Error('list failed') } : { data: [], error: null }),
      remove: async (paths: string[]) => (happened.push(`remove ${bucket} ${paths.length}`), removes() ?? { data: paths.map((name) => ({ name })), error: null }),
    }),
  },
})
const realFetch = globalThis.fetch
globalThis.fetch = (async (_url: string, init: RequestInit) => (reports.push(String(init.body)), new Response('{}'))) as typeof fetch

const server = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  plugins: [{
    name: 'fakes', enforce: 'pre',
    transform: (code, id) => id.includes('/supabase/functions/')
      ? code.replace(/import \{ createClient[^}]*\} from 'https:\/\/esm\.sh[^']+'/, 'const createClient = (...args) => globalThis.__createClient(...args)')
      : undefined,
  }],
})
const load = async (name: string) => (await server.ssrLoadModule(`/supabase/functions/${name}/index.ts`), handler)
const deletion = await load('delete-account')
const daily = await load('clean-scan-uploads')
const realError = console.error
const realWarn = console.warn
const realLog = console.log
console.error = console.warn = console.log = () => {}
test.after(async () => {
  globalThis.fetch = realFetch
  Object.assign(console, { error: realError, warn: realWarn, log: realLog })
  await server.close()
})
beforeEach(() => {
  happened = []
  reports = []
  listed = () => ({ data: { files: FILES, moves: 1, kept: 0 }, error: null })
  removes = () => undefined
  deleteUser = () => ({ error: null })
  scansFail = false
  leftover = () => ({ data: null, error: { code: 'PGRST202', message: 'no such function' } })
  env.DELETE_LEFTOVER_GUESTS = undefined
})
const run = async (fn: Handler) => {
  const response = await fn(new Request('https://project.supabase.co/x', { method: 'POST', headers: { Authorization: 'Bearer x', 'x-push-dispatch-secret': SECRET }, body: '{"confirm":"DELETE"}' }))
  return { status: response.status, body: await response.json() }
}

test('deleting an account: once it is gone, the files left by guests it took over go', async () => {
  assert.deepEqual(await run(deletion), { status: 200, body: { ok: true } })
  assert.deepEqual(happened, ['account', `guest_photo_cleanup ${UID}`, 'remove wine-photos 2'])
  assert.deepEqual(reports, [])
})

test('an account that could not be deleted keeps everything', async () => {
  deleteUser = () => ({ error: { message: 'database down' } })
  assert.equal((await run(deletion)).status, 500)
  assert.deepEqual(happened, ['account'])
})

const TROUBLE: [string, () => void][] = [
  ['the database refuses', () => void (listed = () => ({ data: null, error: { message: 'down' } }))],
  ['the database drops the call', () => void (listed = () => Promise.reject(new TypeError('dropped')))],
  ['an answer nobody expects', () => void (listed = () => ({ data: null, error: null }))],
  ['storage refuses', () => void (removes = () => ({ data: null, error: new Error('down') }))],
  ['the guest was used again', () => void (listed = () => ({ data: { files: [], moves: 1, kept: 1 }, error: null }))],
]
for (const [name, set] of TROUBLE) {
  test(`${name}: the account is deleted all the same, and it is reported`, async () => {
    set()
    assert.deepEqual(await run(deletion), { status: 200, body: { ok: true } })
    assert.equal(reports.length, 1)
    assert.match(reports[0]!, /guest_photos/)
    assert.ok(!reports[0]!.includes(UID) && !reports[0]!.includes(FILES[0]!), 'no id or path in the report')
  })
}

test('no answer at all: the deletion waits 5 seconds and says it is done', async (t) => {
  listed = () => new Promise(() => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const answer = run(deletion)
  let done = false
  void answer.then(() => (done = true))
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  for (let i = 0; i < 20; i++) await settle()
  t.mock.timers.tick(4999)
  for (let i = 0; i < 20; i++) await settle()
  assert.equal(done, false)
  t.mock.timers.tick(1)
  assert.deepEqual(await answer, { status: 200, body: { ok: true } })
})

test('a database without the clean-up: both work as before, and nothing is reported', async () => {
  listed = () => ({ data: null, error: { code: 'PGRST202', message: 'no such function' } })
  assert.deepEqual(await run(deletion), { status: 200, body: { ok: true } })
  assert.deepEqual(await run(daily), { status: 200, body: { ok: true, checked: 0, deleted: 0, guestPhotos: 0 } })
  assert.deepEqual(reports, [])
})

test('the daily job does it for everyone, in at most 10 calls', async () => {
  assert.deepEqual((await run(daily)).body, { ok: true, checked: 0, deleted: 0, guestPhotos: 2 })
  assert.deepEqual(happened, ['guest_photo_cleanup null', 'remove wine-photos 2'])
  happened = []
  listed = () => ({ data: { files: Array.from({ length: 100 }, (_, n) => `a/b/${n}.jpg`), moves: 50, kept: 0 }, error: null })
  assert.equal((await run(daily)).body.guestPhotos, 1000)
  assert.equal(happened.length, 20)
})

test('scan photos and guest photos: neither stops the other', async () => {
  scansFail = true
  const scans = await run(daily)
  assert.deepEqual([scans.status, scans.body.guestPhotos, scans.body.failed], [500, 2, 1])
  scansFail = false
  listed = () => ({ data: null, error: { message: 'down' } })
  const guests = await run(daily)
  assert.deepEqual([guests.status, guests.body.checked, guests.body.failed], [500, 0, 2])
  assert.equal(reports.length, 2)
})

test('a guest in use again is reported by the daily job as a count', async () => {
  listed = () => ({ data: { files: [], moves: 2, kept: 2 }, error: null })
  assert.equal((await run(daily)).status, 200)
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /"kept":2/)
})

const LEFT = '5b1d7c3e-2f4a-4b6c-8d9e-0a1b2c3d4e5f'
test('leftover guests (#1030): only counted, unless the setting is exactly "on", and read again on every run', async () => {
  leftover = () => ({ data: { due: [LEFT], kept: { pro: 2 } }, error: null })
  for (const setting of [undefined, '', 'true', 'ON', 'on ', 'dry']) {
    env.DELETE_LEFTOVER_GUESTS = setting
    happened = []
    reports = []
    const { status, body } = await run(daily)
    assert.deepEqual([status, body.leftoverGuests], [200, { dry_run: true, due: 1, deleted: 0, kept_pro: 2 }], String(setting))
    assert.deepEqual(happened, ['guest_photo_cleanup null', 'remove wine-photos 2'])
    assert.equal(reports.length, 1)
    assert.match(reports[0]!, /"dry_run":true.*"kept_pro":2/)
    assert.ok(!reports[0]!.includes(LEFT), 'no id in the report')
  }
  env.DELETE_LEFTOVER_GUESTS = 'on'
  happened = []
  const { status, body } = await run(daily)
  assert.deepEqual([status, body.leftoverGuests], [200, { dry_run: false, due: 1, deleted: 1, kept_pro: 2 }])
  assert.deepEqual(happened.slice(2), [`guest ${LEFT}`])
})

test('leftover guests: a failure is reported as a count, without ids, and the rest of the job is done', async () => {
  env.DELETE_LEFTOVER_GUESTS = 'on'
  leftover = () => ({ data: { due: [LEFT], kept: {} }, error: null })
  deleteUser = () => ({ error: { message: `no ${LEFT}` } })
  const one = await run(daily)
  assert.deepEqual([one.status, one.body], [500, { ok: false, checked: 0, deleted: 0, guestPhotos: 2, leftoverGuests: { dry_run: false, due: 1, deleted: 0, failed_account: 1 } }])
  assert.equal(reports.length, 1)
  assert.ok(!reports[0]!.includes(LEFT))
  leftover = () => Promise.reject(new TypeError('dropped'))
  assert.deepEqual((await run(daily)).body.leftoverGuests, { dry_run: false, due: 0, deleted: 0, failed_list: 1 })
  // And the other way round.
  leftover = () => ({ data: { due: [], kept: { used: 1 } }, error: null })
  scansFail = true
  listed = () => ({ data: null, error: { message: 'down' } })
  assert.deepEqual((await run(daily)).body.leftoverGuests, { dry_run: false, due: 0, deleted: 0, kept_used: 1 })
})

test('leftover guests: nothing to say, nothing reported', async () => {
  leftover = () => ({ data: { due: [], kept: {} }, error: null })
  assert.deepEqual((await run(daily)).body, { ok: true, checked: 0, deleted: 0, guestPhotos: 2 })
  assert.deepEqual(reports, [])
})
