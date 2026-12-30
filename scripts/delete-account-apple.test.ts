import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { inspect } from 'node:util'
import { createServer } from 'vite'

/**
 * Issue #615: deleting an account takes Decanti off the person's Apple Account.
 * Runs the real edge function in Node, with Deno, the Supabase client and
 * Apple's and PostHog's servers swapped for in-memory fakes, then the app's half.
 */

type Handler = (req: Request) => Promise<Response>
interface AppleCall { path: string; form: URLSearchParams }

const UID = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const APPLE_ID = '001234.abcdef0123456789.0615'
const EMAIL = 'someone@privaterelay.appleid.com'
const CODE = 'c0de.0.secret-code'
const REFRESH = 'r.refresh-token-value'
const ACCESS = 'a.access-token-value'

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const KEY_BODY = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')
const P8 = `-----BEGIN PRIVATE KEY-----\n${KEY_BODY.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`

const APPLE = { provider: 'apple', id: APPLE_ID }
const EMAIL_LOGIN = { provider: 'email', id: UID }

const g = globalThis as Record<string, unknown>
const env: Record<string, string | undefined> = {}
let handler: Handler | undefined
let user: { id: string; email: string; identities?: unknown; app_metadata: object }
/** What happened, in order. */
let happened: string[]
let apple: AppleCall[]
let posthog: { event: string; properties: Record<string, unknown> }[]
let logged: string[]
let deleteFails: boolean
let answers: Record<string, () => Response | Promise<Response>>
let limits: number[]

g.Deno = { env: { get: (key: string) => env[key] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = () => ({
  auth: {
    getUser: async () => ({ data: { user }, error: null }),
    admin: {
      signOut: async () => ({ error: null }),
      deleteUser: async (id: string) => {
        assert.equal(id, UID)
        if (deleteFails) return { error: { message: 'database down' } }
        happened.push('account deleted')
        return { error: null }
      },
    },
  },
  // A database without the guest photo clean-up (#947).
  rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'no such function' } }),
  storage: { from: (bucket: string) => ({ list: async () => (happened.push(`files ${bucket}`), { data: [], error: null }) }) },
})
/** The app's modules read their Supabase session and native plugin from here. */
const app: { invoked: Record<string, unknown>[]; answer: unknown; authorize: (options: unknown) => Promise<unknown>; cleared: number; remindersOff: number } = {
  invoked: [], answer: { data: { ok: true }, error: null }, authorize: async () => ({}), cleared: 0, remindersOff: 0,
}
g.__app = app

const FAKES: Record<string, string> = {
  '@capacitor/core': "export const Capacitor = { isPluginAvailable: () => true }; export const registerPlugin = () => ({ authorize: (o) => globalThis.__app.authorize(o) })",
  './invokeEdgeFunction': 'export const invokeEdgeFunction = async (name, body) => (globalThis.__app.invoked.push({ name, ...body }), globalThis.__app.answer)',
  './clearLocalAccount': 'export const clearLocalAccountData = () => void globalThis.__app.cleared++',
  './howWasIt': 'export const cancelAllHowWasIt = () => void globalThis.__app.remindersOff++',
  './mobileOAuth': 'export const startNativeOAuth = async () => null',
  './platform': "export const nativePlatform = () => 'ios'",
  './supabase': 'export const getSupabase = () => ({}); export const getSavedAccount = async () => null',
  './profileDb': "export const PROFILE_CHANGED_EVENT = 'x'; export const updateDisplayName = async () => {}",
}
const server = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  ssr: { noExternal: ['@capacitor/core'] },
  plugins: [{
    name: 'fakes',
    enforce: 'pre',
    resolveId: (id) => (id in FAKES ? `\0${id}` : undefined),
    load: (id) => FAKES[id.slice(1)],
    transform: (code, id) => id.includes('/supabase/functions/')
      ? code.replace(/import \{ createClient[^}]*\} from 'https:\/\/esm\.sh[^']+'/, 'const createClient = (...args) => globalThis.__createClient(...args)')
      : undefined,
  }],
})
await server.ssrLoadModule('/supabase/functions/delete-account/index.ts')
assert.ok(handler)
const { deleteMyAccount, deleteLoginOf, APPLE_ACCESS_LEFT } = (await server.ssrLoadModule('/src/lib/deleteAccount.ts')) as typeof import('../src/lib/deleteAccount.ts')
const { confirmDeletionWithApple } = (await server.ssrLoadModule('/src/lib/appleSignIn.ts')) as typeof import('../src/lib/appleSignIn.ts')

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const idToken = (sub: string) => `e30.${Buffer.from(JSON.stringify({ sub, email: EMAIL })).toString('base64url')}.sig`

const real = { fetch: globalThis.fetch, timeout: AbortSignal.timeout, log: console.log, warn: console.warn, error: console.error }
test.after(() => server.close())

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key]
  Object.assign(env, {
    SUPABASE_URL: 'https://project.supabase.co', POSTHOG_KEY: 'phc_test',
    SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}',
    APPLE_SIWA_KEY_ID: 'KEYID12345', APPLE_SIWA_TEAM_ID: 'TEAMID1234', APPLE_SIWA_KEY_P8: P8,
  })
  user = { id: UID, email: EMAIL, identities: [APPLE], app_metadata: { provider: 'apple', providers: ['apple'] } }
  happened = []
  apple = []
  posthog = []
  logged = []
  limits = []
  deleteFails = false
  answers = {
    '/auth/token': () => json({ access_token: ACCESS, refresh_token: REFRESH, id_token: idToken(APPLE_ID) }),
    '/auth/revoke': () => new Response(''),
  }
  const log = (...args: unknown[]) => void logged.push(args.map((arg) => (typeof arg === 'string' ? arg : inspect(arg))).join(' '))
  Object.assign(console, { log, warn: log, error: log })
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'us.i.posthog.com') {
      posthog.push(JSON.parse(String(init.body)))
      return json({})
    }
    assert.equal(url.host, 'appleid.apple.com', `unexpected request to ${url}`)
    happened.push(`apple ${url.pathname}`)
    apple.push({ path: url.pathname, form: init.body as URLSearchParams })
    // As fetch does: a request that runs into its limit fails with the signal's reason.
    const late = new Promise<never>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))
    return Promise.race([answers[url.pathname](), late])
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = real.fetch
  AbortSignal.timeout = real.timeout
  Object.assign(console, { log: real.log, warn: real.warn, error: real.error })
})

async function remove(body: object = { appleCode: CODE }) {
  const res = await handler!(new Request('https://x/delete-account', {
    method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify({ confirm: 'DELETE', ...body }),
  }))
  return { status: res.status, body: await res.json() }
}

const KEPT = { status: 200, body: { ok: true, appleAccess: 'not_removed' } }
const steps = () => posthog.map(({ properties: p }) => [p.step, p.status, p.apple_error])

/** Nothing that names or signs in the person, or signs for us, was logged or sent to PostHog. */
function assertNothingLeaked() {
  const said = [...logged, JSON.stringify(posthog)].join('\n')
  const secrets = [CODE, REFRESH, ACCESS, APPLE_ID, EMAIL, idToken(APPLE_ID), KEY_BODY.slice(0, 40), ...apple.map(({ form }) => form.get('client_secret')!)]
  for (const secret of secrets) assert.ok(!said.includes(secret), `leaked ${secret}`)
}

test('success: exchanges the code, revokes the token, then deletes', async () => {
  assert.deepEqual(await remove(), { status: 200, body: { ok: true, appleAccess: 'removed' } })
  assert.deepEqual([happened.slice(0, 2), happened.at(-1)], [['apple /auth/token', 'apple /auth/revoke'], 'account deleted'])
  const [token, revoke] = apple.map(({ form }) => Object.fromEntries(form))
  assert.deepEqual([token.grant_type, token.code, token.client_id], ['authorization_code', CODE, 'com.northline.decanti'])
  assert.deepEqual([revoke.token, revoke.token_type_hint, revoke.client_id], [REFRESH, 'refresh_token', 'com.northline.decanti'])
  assert.deepEqual([logged, posthog], [[], []])
})

test('the client secret is a short-lived ES256 token Apple can check, however the key was pasted', async () => {
  for (const pasted of [P8, KEY_BODY, P8.replaceAll('\n', '\\n')]) {
    env.APPLE_SIWA_KEY_P8 = pasted
    apple = []
    assert.equal((await remove()).body.appleAccess, 'removed')
    const [head, claims, signature] = apple[0].form.get('client_secret')!.split('.')
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())
    assert.deepEqual([read(head).alg, read(head).kid], ['ES256', 'KEYID12345'])
    const { iss, sub, aud, iat, exp } = read(claims)
    assert.deepEqual([iss, sub, aud, exp - iat], ['TEAMID1234', 'com.northline.decanti', 'https://appleid.apple.com', 300])
    assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${claims}`)))
  }
})

test("Apple's errors never stop the deletion, and only the step, status and error name are reported", async () => {
  const refuse = () => json({ error: 'invalid_grant', error_description: `The code ${CODE} was used by ${EMAIL}` }, 400)
  const cases: [path: string, answer: () => Response | Promise<Response>, reported: unknown[]][] = [
    ['/auth/token', refuse, ['apple_exchange', 400, 'invalid_grant']],
    ['/auth/token', () => new Response('<html>', { status: 503 }), ['apple_exchange', 503, 'unexpected_answer']],
    ['/auth/token', () => json({ error: CODE }, 400), ['apple_exchange', 400, 'unexpected_answer']],
    ['/auth/token', () => json({ access_token: ACCESS }), ['apple_exchange', undefined, 'unexpected_answer']],
    ['/auth/token', () => Promise.reject(new TypeError(`failed for ${CODE}`)), ['apple_exchange', undefined, 'network']],
    ['/auth/revoke', () => json({ error: 'invalid_client' }, 401), ['apple_revoke', 401, 'invalid_client']],
  ]
  for (const [path, answer, reported] of cases) {
    const usual = answers[path]
    answers[path] = answer
    happened = []
    posthog = []
    assert.deepEqual(await remove(), KEPT)
    assert.equal(happened.at(-1), 'account deleted')
    assert.deepEqual(steps(), [reported])
    assertNothingLeaked()
    answers[path] = usual
  }
})

test('an Apple that never answers is given up after 5 seconds, for each call', async () => {
  AbortSignal.timeout = (ms) => {
    limits.push(ms)
    return real.timeout.call(AbortSignal, 20)
  }
  for (const [path, step, calls] of [['/auth/token', 'apple_exchange', 1], ['/auth/revoke', 'apple_revoke', 2]] as const) {
    const usual = answers[path]
    answers[path] = () => new Promise(() => {})
    limits = []
    posthog = []
    // Keeps Node alive while only the abort timer runs.
    const awake = setInterval(() => {}, 5)
    assert.deepEqual(await remove(), KEPT)
    clearInterval(awake)
    assert.deepEqual([limits, steps()], [Array(calls).fill(5000), [[step, undefined, 'timeout']]])
    answers[path] = usual
  }
  assertNothingLeaked()
})

test('a missing or unreadable secret: the account is deleted and Apple is never asked', async () => {
  for (const name of ['APPLE_SIWA_KEY_ID', 'APPLE_SIWA_TEAM_ID', 'APPLE_SIWA_KEY_P8']) {
    const value = env[name]
    env[name] = undefined
    assert.deepEqual(await remove(), KEPT)
    env[name] = value
  }
  for (const broken of ['not a key', KEY_BODY.slice(0, 80)]) {
    env.APPLE_SIWA_KEY_P8 = broken
    assert.deepEqual(await remove(), KEPT)
    assert.ok(!logged.join().includes(broken))
  }
  assert.deepEqual(steps().map(([step]) => step), ['apple_no_secrets', 'apple_no_secrets', 'apple_no_secrets', 'apple_client_secret', 'apple_client_secret'])
  assert.equal(apple.length, 0)
  assert.equal(happened.filter((what) => what === 'account deleted').length, 5)
  assertNothingLeaked()
})

test("another person's Apple Account on the phone: nothing is revoked", async () => {
  answers['/auth/token'] = () => json({ refresh_token: REFRESH, id_token: idToken('009999.someone-else') })
  assert.deepEqual(await remove(), KEPT)
  assert.deepEqual([apple.map(({ path }) => path), happened.at(-1), posthog], [['/auth/token'], 'account deleted', []])
  assert.ok(!logged.join().includes('009999'))
  assertNothingLeaked()
})

test('the server decides who has an Apple login: without one, a code from the app is ignored', async () => {
  user = { id: UID, email: 'a@b.c', identities: [EMAIL_LOGIN, { provider: 'google', id: '1' }], app_metadata: { providers: ['email', 'google'] } }
  for (const body of [{}, { appleCode: CODE }]) assert.deepEqual(await remove(body), { status: 200, body: { ok: true } })
  user.identities = undefined
  assert.deepEqual(await remove(), { status: 200, body: { ok: true } })
  assert.deepEqual([apple, logged, posthog], [[], [], []])
})

test('an Apple login beside another one is found, also when the list of logins is missing', async () => {
  user.identities = [EMAIL_LOGIN, APPLE]
  assert.equal((await remove()).body.appleAccess, 'removed')
  user.identities = undefined
  assert.deepEqual(await remove(), KEPT)
})

test('no code (an older build, Android, "Delete without it"): deletes as before, and is not reported as a fault', async () => {
  for (const body of [{}, { appleCode: null }, { appleCode: '' }, { appleCode: { a: 1 } }]) assert.deepEqual(await remove(body), KEPT)
  assert.deepEqual([apple, posthog], [[], []])
})

test('a deletion that fails after Apple was told shows the usual error, and can be tried again', async () => {
  deleteFails = true
  assert.deepEqual(await remove(), { status: 500, body: { error: 'Account deletion did not finish. Sign in and try again.' } })
  deleteFails = false
  assert.deepEqual((await remove()).body, { ok: true, appleAccess: 'removed' })
  assertNothingLeaked()
})

test('without DELETE typed, Apple is not asked', async () => {
  assert.equal((await remove({ confirm: 'delete', appleCode: CODE })).status, 400)
  assert.deepEqual(happened, [])
})

test('the app: which accounts see the sheet', () => {
  const none = { app_metadata: {}, identities: [] }
  assert.notEqual(deleteLoginOf(null), 'apple')
  assert.notEqual(deleteLoginOf(none), 'apple')
  assert.notEqual(deleteLoginOf({ app_metadata: { provider: 'google', providers: ['google', 'email'] } }), 'apple')
  assert.equal(deleteLoginOf({ app_metadata: { provider: 'email', providers: ['email', 'apple'] } }), 'apple')
  assert.equal(deleteLoginOf({ app_metadata: {}, identities: [{ ...APPLE, user_id: UID, identity_id: 'i' }] }), 'apple')
})

test('the app: the sheet gives a code, and a closed or failed one gives none and logs no detail', async () => {
  const asked: unknown[] = []
  app.authorize = async (options) => (asked.push(options), { authorizationCode: CODE })
  assert.equal(await confirmDeletionWithApple(), CODE)
  assert.match(JSON.stringify(asked), /^\[\{"nonce":"[0-9a-f]{64}","forDeletion":true\}\]$/)
  for (const code of ['CANCELED', 'FAILED']) {
    app.authorize = async () => { throw Object.assign(new Error(`${EMAIL} ${CODE}`), { code }) }
    assert.equal(await confirmDeletionWithApple(), null)
  }
  // A build whose plugin doesn't know about deletions.
  app.authorize = async () => ({ identityToken: 'x' })
  assert.equal(await confirmDeletionWithApple(), null)
  assertNothingLeaked()
})

test('the app: what is sent, and when the welcome screen says how to remove Decanti from Apple', async () => {
  const run = async (data: object, login: boolean, code?: string) => {
    app.invoked = []
    app.answer = { data, error: null }
    const before = app.remindersOff
    const said = await deleteMyAccount({ login: login ? 'apple' : 'email', code })
    // It isn't waited for, and the test must not end before it has loaded.
    while (app.remindersOff === before) await new Promise((resolve) => setTimeout(resolve, 5))
    return [said, app.invoked]
  }
  const sent = { name: 'delete-account', confirm: 'DELETE' }
  assert.deepEqual(await run({ ok: true, appleAccess: 'removed' }, true, CODE), [undefined, [{ ...sent, appleCode: CODE }]])
  assert.deepEqual(await run({ ok: true, appleAccess: 'not_removed' }, true), [APPLE_ACCESS_LEFT, [sent]])
  // The server knows of an Apple login the app didn't.
  assert.deepEqual(await run({ ok: true, appleAccess: 'not_removed' }, false), [APPLE_ACCESS_LEFT, [sent]])
  assert.deepEqual(await run({ ok: true }, false), [undefined, [sent]])
  // The function from before #615: deletes, and Apple wasn't told.
  assert.deepEqual(await run({ ok: true }, true, CODE), [APPLE_ACCESS_LEFT, [{ ...sent, appleCode: CODE }]])
  const cleared = app.cleared
  app.answer = { data: null, error: new Error('Sign in required.') }
  await assert.rejects(deleteMyAccount({ login: 'apple', code: CODE }), /Couldn't delete your account/)
  assert.equal(app.cleared, cleared, 'the phone keeps its copy')
})
