import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createServer } from 'vite'

/**
 * Issue #662: what a failed account deletion says. The real Supabase client
 * and `invokeEdgeFunction` run over a fake `fetch`, so their own wording is
 * what has to stay off the screen. A 401 says what this person can do (#709).
 */

const UNCONFIRMED = "We couldn't confirm your account was deleted. Check your connection and try again."
const SIGNED_OUT = {
  guest: "We couldn't confirm your sign-in. Your account may already be deleted. Connect to the internet, close Decanti completely and open it again. If your cellar opens, delete your account again. If it opens empty and you see this message again, your account is already gone.",
  email: "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in again. If you get in, delete your account again. If your email and password don't match, it's probably already gone.",
  apple: "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in with Apple. If you get in, delete your account again, even if your cellar is empty.",
  google: "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in with Google. If you get in, delete your account again, even if your cellar is empty.",
}
type Login = keyof typeof SIGNED_OUT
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
  './supabase': 'const app = globalThis.__app; export const getSupabase = () => ({ auth: { getSession: () => app.getSession() }, functions: app.functions }); export const hasSavedSession = async () => app.savedSession; export const getSavedAccount = async () => null',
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
const { deleteMyAccount, deleteFailureMessage, deleteLoginOf, mayBeDeleted } = (await server.ssrLoadModule('/src/lib/deleteAccount.ts')) as typeof import('../src/lib/deleteAccount.ts')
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
async function said(login: Login = 'email'): Promise<string> {
  logged = []
  const error = await deleteMyAccount({ login }).then(() => assert.fail('it was deleted'), (err: unknown) => err)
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

test('a 401 says the account may already be gone, and what this login can do, whatever its body and on a retry too', async () => {
  const bodies = [json({ error: 'Invalid session.' }, 401), json({ error: 'Sign in required.' }, 401), json({ code: 401, message: 'Invalid JWT' }, 401), new Response('', { status: 401 }), new Response('<html>', { status: 401 })]
  for (const login of Object.keys(SIGNED_OUT) as Login[]) {
    for (const body of bodies) {
      answer = () => body.clone()
      assert.equal(await said(login), SIGNED_OUT[login], 'first try')
      answer = () => Promise.reject(new TypeError('Failed to fetch'))
      assert.equal(await said(login), UNCONFIRMED)
      answer = () => body.clone()
      assert.equal(await said(login), SIGNED_OUT[login], 'after a lost answer')
    }
  }
  assert.doesNotMatch(SIGNED_OUT.guest, /sign out/i)
})

test('which login the words are for: Apple, else Google, else email, and a guest has none', () => {
  const identity = (provider: string) => ({ id: 'x', user_id: 'u', identity_id: 'i', provider })
  const providers = (...names: string[]) => ({ app_metadata: { provider: names[0], providers: names } })
  const cases: [Login, Parameters<typeof deleteLoginOf>[0]][] = [
    ['guest', { app_metadata: {}, identities: [], is_anonymous: true }],
    ['email', providers('email')],
    ['email', null],
    ['google', providers('google')],
    ['google', providers('email', 'google')],
    ['google', { app_metadata: {}, identities: [identity('email'), identity('google')] }],
    ['apple', providers('apple')],
    ['apple', providers('email', 'google', 'apple')],
    ['apple', { ...providers('google'), identities: [identity('google'), identity('apple')] }],
    // A guest who has just added a login.
    ['google', { ...providers('google'), is_anonymous: true }],
  ]
  for (const [login, user] of cases) assert.equal(deleteLoginOf(user), login, JSON.stringify(user))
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
  assert.deepEqual([UNCONFIRMED, ...Object.values(SIGNED_OUT), FAILED, 'Account deletion did not finish. Sign in and try again.'].map(mayBeDeleted), [true, true, true, true, true, false, false])
})
