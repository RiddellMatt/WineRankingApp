import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createServer } from 'vite'

/**
 * Issue #662: what a failed account deletion says. The real Supabase client
 * and `invokeEdgeFunction` run over a fake `fetch`, so their own wording is
 * what has to stay off the screen.
 */

const UNCONFIRMED = "We couldn't confirm your account was deleted. Check your connection and try again."
const SIGNED_OUT = "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in again to check."
const FAILED = "Couldn't delete your account. Please try again."

let answer: (init: RequestInit) => Response | Promise<Response>
const app = {
  away: false, cleared: 0, savedSession: true,
  getSession: async (): Promise<unknown> => ({ data: { session: { access_token: 'jwt' } }, error: null }),
  functions: createClient('https://project.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (_url, init) => answer(init!) },
  }).functions,
}
;(globalThis as Record<string, unknown>).__app = app

const FAKES: Record<string, string> = {
  './accountAway': 'export const accountAway = () => globalThis.__app.away',
  './supabase': 'const app = globalThis.__app; export const getSupabase = () => ({ auth: { getSession: () => app.getSession() }, functions: app.functions }); export const hasSavedSession = async () => app.savedSession',
  './clearLocalAccount': 'export const clearLocalAccountData = () => void globalThis.__app.cleared++',
  './howWasIt': 'export const cancelAllHowWasIt = () => {}',
}
const server = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  plugins: [{
    name: 'fakes', enforce: 'pre',
    resolveId: (id) => (id in FAKES ? `\0${id}` : undefined),
    load: (id) => FAKES[id.slice(1)],
  }],
})
const { deleteMyAccount, deleteFailureMessage, mayBeDeleted } = (await server.ssrLoadModule('/src/lib/deleteAccount.ts')) as typeof import('../src/lib/deleteAccount.ts')
test.after(() => server.close())

const realError = console.error
const session = app.getSession
let logged: unknown[][]
beforeEach(() => {
  Object.assign(app, { away: false, cleared: 0, savedSession: true, getSession: session })
  logged = []
  console.error = (...args) => void logged.push(args)
})
afterEach(() => {
  console.error = realError
})

/** What the screen says, the way AccountPanel gets it. The phone's cellar must stay and the raw error be logged. */
async function said(): Promise<string> {
  logged = []
  const error = await deleteMyAccount({ login: false }).then(() => assert.fail('it was deleted'), (err: unknown) => err)
  const message = deleteFailureMessage(error)
  assert.equal(app.cleared, 0, 'the phone keeps its copy')
  assert.equal(logged.length, 1, 'the raw error goes to the console, once')
  assert.ok(logged[0][1] instanceof Error)
  return message
}
const json = (body: unknown, status: number, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

test('no answer: a dropped connection, a timeout, a relay error or a reply cut off partway', async () => {
  const cutOff = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('Load failed')) }), { headers: { 'Content-Type': 'application/json' } })
  const cases: [string, typeof answer][] = [
    ['dropped', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['timed out', () => Promise.reject(new DOMException('signal is aborted without reason', 'AbortError'))],
    ['relay', () => json({ error: 'relay wording' }, 500, { 'x-relay-error': 'true' })],
    ['cut off', cutOff],
    ['half a reply', () => new Response('{"ok":tr', { headers: { 'Content-Type': 'application/json' } })],
  ]
  for (const [what, given] of cases) {
    answer = given
    assert.equal(await said(), UNCONFIRMED, what)
  }
  app.away = true
  assert.equal(await said(), UNCONFIRMED, 'the account is away')
})

test("a 502, 503 or 504, and any other 5xx without the function's own text", async () => {
  for (const status of [502, 503, 504]) {
    for (const body of ['<html>Bad gateway</html>', '', '{"error":"upstream request timeout"}']) {
      answer = () => new Response(body, { status })
      assert.equal(await said(), UNCONFIRMED, `${status} ${body}`)
    }
  }
  for (const body of ['', '<html>', 'null', '{}', '{"error":{"code":1}}', '{"code":"WORKER_LIMIT","message":"Worker failed"}']) {
    for (const status of [500, 546]) {
      answer = () => new Response(body, { status })
      assert.equal(await said(), UNCONFIRMED, `${status} ${body}`)
    }
  }
})

test('a 401 says the account may already be gone', async () => {
  for (const body of [{ error: 'Invalid session.' }, { error: 'Sign in required.' }, { code: 401, message: 'Invalid JWT' }]) {
    answer = () => json(body, 401)
    assert.equal(await said(), SIGNED_OUT)
  }
})

test("the function's own words on other statuses are shown as they are", async () => {
  const cases: [number, string][] = [
    [500, 'Account deletion did not finish. Sign in and try again.'],
    [500, 'Could not delete the account.'],
    [400, 'Type DELETE to confirm.'],
  ]
  for (const [status, error] of cases) {
    answer = () => json({ error }, status)
    assert.equal(await said(), error)
  }
})

test('every other failure is one plain sentence', async () => {
  for (const [body, status] of [[{ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404], [{ error: 'Not found' }, 404], [{ message: 'slow down' }, 429], [{}, 400], [{ ok: false }, 200]] as const) {
    answer = () => json(body, status)
    assert.equal(await said(), FAILED, `${status}`)
  }
  app.getSession = async () => { throw new TypeError("undefined is not an object (evaluating 'a.b')") }
  assert.equal(await said(), FAILED, 'thrown')
  Object.assign(app, { savedSession: false, getSession: async () => ({ data: { session: null }, error: null }) })
  assert.equal(await said(), FAILED, 'no session')
})

test('only a lost answer and a 401 leave it unknown whether the account is gone', () => {
  assert.deepEqual([UNCONFIRMED, SIGNED_OUT, FAILED, 'Account deletion did not finish. Sign in and try again.'].map(mayBeDeleted), [true, true, false, false])
})
