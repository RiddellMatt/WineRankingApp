import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { createServer } from 'vite'
import { supabaseKeyKind } from './supabase-key-kind.mjs'

/**
 * Supabase is replacing the legacy anon and service_role keys with publishable
 * and secret ones (#747). Every edge function takes its keys from
 * _shared/keys.ts; the two scripts tell the kinds apart. Every key here is made up.
 */

type Handler = (req: Request) => Promise<Response>
const FUNCTIONS = 'supabase/functions'
const names = readdirSync(FUNCTIONS).filter((name) => !name.startsWith('_')).sort()
const SECRET = 'sb_secret_test'
const PUBLISHABLE = 'sb_publishable_test'
const token = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`

const env: Record<string, string | undefined> = {}
let handler: Handler | undefined
let createClient: (url: string, key: string, options?: { global?: { headers?: Record<string, string> } }) => unknown
const g = globalThis as Record<string, unknown>
g.Deno = { env: { get: (name: string) => env[name] }, serve: (fn: Handler) => (handler = fn) }
g.__createClient = (...args: Parameters<typeof createClient>) => createClient(...args)

function setEnv(values: Record<string, string>) {
  for (const name of Object.keys(env)) delete env[name]
  Object.assign(env, values)
}

const server = await createServer({
  configFile: false,
  envDir: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  plugins: [
    {
      name: 'fake-supabase-client',
      enforce: 'pre',
      transform: (code, id) =>
        id.includes('/supabase/functions/')
          ? code
              .replace(
                /import \{ createClient[^}]*\} from 'https:\/\/esm\.sh[^']+'/,
                'const createClient = (...args) => globalThis.__createClient(...args)',
              )
              // Signs pushes, which nothing here gets as far as sending.
              .replace(/import \{ create, getNumericDate \} from 'https:\/\/deno\.land[^']+'/, '')
          : undefined,
    },
  ],
})
test.after(() => server.close())

const PUSH_SECRET = 'push-secret'
const WEBHOOK_AUTH = 'webhook-auth'
const EVIDENCE_SECRET = 'evidence-secret-of-at-least-32-characters'
const ID = '11111111-1111-4111-8111-111111111111'
const NEW_KEYS = {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET }),
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: PUBLISHABLE }),
  GEMINI_API_KEY: 'gemini',
  PUSH_DISPATCH_SECRET: PUSH_SECRET,
  REVENUECAT_WEBHOOK_AUTHORIZATION: WEBHOOK_AUTH,
  HOLD_EVIDENCE_SECRET: EVIDENCE_SECRET,
}
const handlers: Record<string, Handler> = {}
setEnv(NEW_KEYS)
for (const name of names) {
  handler = undefined
  await server.ssrLoadModule(`/${FUNCTIONS}/${name}/index.ts`)
  assert.ok(handler, `${name} did not call Deno.serve`)
  handlers[name] = handler
}

/** A fresh copy of the helper, as a newly started function has: it warns once per copy. */
let copies = 0
async function keys(values: Record<string, string>) {
  setEnv(values)
  return (await server.ssrLoadModule(`/${FUNCTIONS}/_shared/keys.ts?copy=${++copies}`)) as typeof import('../supabase/functions/_shared/keys.ts')
}

async function withConsole<T>(run: () => Promise<T> | T): Promise<{ result: T; lines: string[] }> {
  const real = { log: console.log, warn: console.warn, error: console.error }
  const lines: string[] = []
  const log = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
  Object.assign(console, { log, warn: log, error: log })
  try {
    return { result: await run(), lines }
  } finally {
    Object.assign(console, real)
  }
}

for (const { get, name, legacyName } of [
  { get: 'secretKey', name: 'SUPABASE_SECRET_KEYS', legacyName: 'SUPABASE_SERVICE_ROLE_KEY' },
  { get: 'publishableKey', name: 'SUPABASE_PUBLISHABLE_KEYS', legacyName: 'SUPABASE_ANON_KEY' },
] as const) {
  test(`${get}: the default entry of ${name}, with nothing logged`, async () => {
    const helper = await keys({ [name]: '{"other":"sb_other","default":"sb_new"}', [legacyName]: 'legacy-value' })
    const { result, lines } = await withConsole(() => helper[get]())
    assert.equal(result, 'sb_new')
    assert.deepEqual(lines, [])
  })

  const unusable: [string, string | undefined, string][] = [
    ['missing', undefined, 'is missing'],
    ['blank', ' ', 'is missing'],
    ['a bare key', 'sb_leaky_value', 'is not valid JSON'],
    ['cut off', '{"default":"sb_leaky_value', 'is not valid JSON'],
    ['without a default', '{"other":"sb_leaky_value"}', 'has no default key'],
    ['with an empty default', '{"default":""}', 'has no default key'],
    ['with a default that is not text', '{"default":{"key":"sb_leaky_value"}}', 'has no default key'],
    ['null', 'null', 'has no default key'],
  ]
  for (const [what, value, problem] of unusable) {
    test(`${get}: ${name} ${what} falls back to ${legacyName}, with one warning and no value`, async () => {
      const helper = await keys({ ...(value === undefined ? {} : { [name]: value }), [legacyName]: 'legacy-value' })
      const { result, lines } = await withConsole(() => [helper[get](), helper[get]()])
      assert.deepEqual(result, ['legacy-value', 'legacy-value'])
      assert.deepEqual(lines, [`${name} ${problem}; using ${legacyName} instead`])
    })
  }
}

test('with neither variable set there is no key, and each variable is named once', async () => {
  const helper = await keys({})
  const { result, lines } = await withConsole(() => [helper.secretKey(), helper.publishableKey()])
  assert.deepEqual(result, [undefined, undefined])
  assert.equal(lines.length, 2)
})

test('only _shared/keys.ts names the key variables', () => {
  const files = readdirSync(FUNCTIONS, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`)
  assert.ok(files.length > names.length)
  const naming = files.filter((file) =>
    /SUPABASE_(SERVICE_ROLE_KEY|ANON_KEY|SECRET_KEYS|PUBLISHABLE_KEYS)/.test(readFileSync(file, 'utf8')))
  assert.deepEqual(naming, [`${FUNCTIONS}/_shared/keys.ts`])
})

/** Whether Supabase itself asks for a signed-in user's token before the function runs. */
const VERIFY_JWT: Record<string, boolean> = {
  'clean-scan-uploads': false,
  'delete-account': true,
  'dispatch-notification-push': false,
  'find-friend': true,
  'hold-evidence': false,
  'log-scan-correction': true,
  'redeem-pro': true,
  'register-push-token': true,
  'revenuecat-webhook': false,
  'scan-label': true,
  'scan-menu': true,
  'send-dinner-nudges': false,
  'send-trial-reminders': false,
  'sync-revenuecat-entitlement': true,
  'top-list': false,
  'wine-share': false,
}

test('verify_jwt is what it was for every function (on unless config.toml says otherwise)', () => {
  const config = readFileSync('supabase/config.toml', 'utf8')
  const actual = Object.fromEntries(names.map((name) =>
    [name, !new RegExp(`\\[functions\\.${name}\\]\\nverify_jwt = false`).test(config)]))
  assert.deepEqual(actual, VERIFY_JWT)
})

/** Calls the function and lists the clients it made: the key, and whose token it carried. */
async function call(name: string, headers: Record<string, string>, user: { id: string } | null) {
  setEnv(NEW_KEYS)
  const clients: { key: string; authorization?: string }[] = []
  createClient = (_url, key, options) => {
    clients.push({ key, authorization: options?.global?.headers?.Authorization })
    // Enough to say who is signed in. Anything past that fails here, which ends the call.
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } }
  }
  const get = name === 'top-list' || name === 'wine-share'
  const request = new Request(`https://project.supabase.co/functions/v1/${name}?id=${ID}&format=json`, {
    method: get ? 'GET' : 'POST',
    headers,
    // hold-evidence refuses fields it doesn't know.
    body: get ? undefined : JSON.stringify(name === 'hold-evidence' ? { report_id: ID } : {
      confirm: 'DELETE', notification_id: ID, code: 'CODE', email: 'someone@example.com', token: 'device', platform: 'ios',
      scanType: 'label', baseline: { name: 'Barolo' }, final: { name: 'Barbera' }, mimeType: 'image/jpeg', storagePath: `${ID}/photo.jpg`,
      event: { type: 'INITIAL_PURCHASE', app_user_id: ID, entitlement_ids: ['pro'] },
    }),
  })
  const { result, lines } = await withConsole(() => handlers[name](request).catch(() => null))
  return { status: result?.status, clients, lines }
}

for (const name of names.filter((name) => VERIFY_JWT[name])) {
  test(`${name}: refuses a call without a signed-in user`, async () => {
    const noToken = await call(name, {}, null)
    assert.equal(noToken.status, 401)
    assert.deepEqual(noToken.clients, [])

    const noUser = await call(name, { Authorization: `Bearer ${PUBLISHABLE}` }, null)
    assert.equal(noUser.status, 401)
    assert.deepEqual(noUser.clients, [{ key: PUBLISHABLE, authorization: `Bearer ${PUBLISHABLE}` }])
  })

  test(`${name}: checks the person with the publishable key, then uses the secret key`, async () => {
    const { clients, lines } = await call(name, { Authorization: 'Bearer their-token' }, { id: ID })
    assert.deepEqual(clients, [
      { key: PUBLISHABLE, authorization: 'Bearer their-token' },
      { key: SECRET, authorization: undefined },
    ])
    assert.doesNotMatch(lines.join('\n'), /using SUPABASE_/)
  })
}

for (const name of names.filter((name) => !VERIFY_JWT[name])) {
  test(`${name}: uses the secret key`, async () => {
    const { clients, lines } = await call(name, { 'x-push-dispatch-secret': PUSH_SECRET, 'x-evidence-secret': EVIDENCE_SECRET, Authorization: WEBHOOK_AUTH }, null)
    assert.ok(clients.length > 0)
    assert.deepEqual([...new Set(clients.map((client) => client.key))], [SECRET])
    assert.doesNotMatch(lines.join('\n'), /using SUPABASE_/)
  })
}

test('the kinds of key are told apart', () => {
  assert.equal(supabaseKeyKind(PUBLISHABLE), 'publishable')
  assert.equal(supabaseKeyKind(SECRET), 'secret')
  assert.equal(supabaseKeyKind(token('anon')), 'legacy anon')
  assert.equal(supabaseKeyKind(token('service_role')), 'legacy service_role')
  assert.equal(supabaseKeyKind('eyJnot-a-token'), 'legacy anon')
  assert.equal(supabaseKeyKind('something-else'), 'unknown')
})

/** Set to empty rather than left out, so a developer's own .env.local is never read. */
const NO_KEYS = { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', SUPABASE_SECRET_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' }
function runScript(args: string[], values: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, args, { env: { ...process.env, ...NO_KEYS, ...values } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr }))
  })
}

const checkEnv = (key: string) =>
  runScript(['scripts/check-env.mjs'], { VITE_SUPABASE_URL: 'https://project.supabase.co', VITE_SUPABASE_ANON_KEY: key })

test('check-env says which kind of client key the build has, never the key', async () => {
  for (const [key, kind] of [[PUBLISHABLE, 'publishable'], [token('anon'), 'legacy anon']]) {
    const { code, out } = await checkEnv(key)
    assert.equal(code, 0, out)
    assert.match(out, new RegExp(`Client key: ${kind}\\.`))
    assert.ok(!out.includes(key))
  }
})

test('check-env stops a build with a secret key, a placeholder or no key', async () => {
  for (const key of [SECRET, token('service_role'), 'your-publishable-key-here', 'your-anon-key-here', 'something-else', '']) {
    const { code, out } = await checkEnv(key)
    assert.equal(code, 1, out)
    assert.ok(!key || !out.includes(key))
  }
})

/** A stand-in project that answers the reset's reads and notes the key each came with. */
async function dryRun(values: Record<string, string>) {
  const requests: { method: string; path: string; apikey: unknown }[] = []
  const project = createHttpServer((req, res) => {
    const path = (req.url ?? '').split('?')[0]
    requests.push({ method: req.method ?? '', path, apikey: req.headers.apikey })
    res.setHeader('content-type', 'application/json')
    res.setHeader('content-range', '0-0/3')
    const profile = { id: ID, display_name: 'Test', email: 'someone@example.com', is_pro: false }
    res.end(JSON.stringify(path === '/rest/v1/profiles' ? [profile] : []))
  })
  await new Promise<void>((resolve) => project.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(project.address() as AddressInfo).port}`
  const { code, out } = await runScript(['scripts/reset-profile.mjs', '--id', ID],
    { VITE_SUPABASE_URL: url, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', ...values })
  project.closeAllConnections()
  await new Promise((resolve) => project.close(resolve))
  return { code, out, requests }
}

test('reset-profile: a dry run works with the secret key, and before it with the old name', async () => {
  const old = token('service_role')
  for (const [values, key] of [
    [{ SUPABASE_SECRET_KEY: SECRET }, SECRET],
    [{ SUPABASE_SECRET_KEY: SECRET, SUPABASE_SERVICE_ROLE_KEY: old }, SECRET],
    [{ SUPABASE_SERVICE_ROLE_KEY: old }, old],
  ] as [Record<string, string>, string][]) {
    const { code, out, requests } = await dryRun(values)
    assert.equal(code, 0, out)
    assert.match(out, /wines: 3\n/)
    assert.match(out, /No rows deleted/)
    assert.ok(!out.includes(key))
    assert.deepEqual([...new Set(requests.map((request) => request.apikey))], [key])
    // Reads only. Listing a folder in storage is a POST.
    assert.deepEqual(
      requests.filter(({ method, path }) => !['GET', 'HEAD'].includes(method) && path !== '/storage/v1/object/list/ai-scan-uploads'),
      [],
    )
  }
})

test('reset-profile refuses the public keys, and no key, before any request', async () => {
  for (const values of [
    { SUPABASE_SECRET_KEY: PUBLISHABLE },
    { SUPABASE_SECRET_KEY: token('anon') },
    { SUPABASE_SERVICE_ROLE_KEY: PUBLISHABLE },
    { SUPABASE_SERVICE_ROLE_KEY: token('anon') },
    // Never quietly passed over for a good key under the old name.
    { SUPABASE_SECRET_KEY: PUBLISHABLE, SUPABASE_SERVICE_ROLE_KEY: token('service_role') },
    { SUPABASE_SECRET_KEY: 'same', VITE_SUPABASE_ANON_KEY: 'same' },
    {},
  ] as Record<string, string>[]) {
    const { code, out, requests } = await dryRun(values)
    assert.equal(code, 1, out)
    assert.match(out, /SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/)
    assert.deepEqual(requests, [])
    for (const value of Object.values(values)) assert.ok(value === 'same' || !out.includes(value))
  }
})
