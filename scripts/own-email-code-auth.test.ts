import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer, type AddressInfo } from 'node:net'
import test from 'node:test'
import { createElement } from 'react'
import { createServer } from 'vite'
import type { useAuth } from '../src/context/AuthContext.tsx'
import { COULD_NOT_REACH, RESET_CODE_FAILED } from '../src/lib/supabaseConfig.ts'
import { ROLES, schemaFiles, STORAGE_AND_GRANTS } from './support/friends-database.ts'
import { freePort, missingPrograms, SECRET, startApi, until } from './support/postgrest.ts'

/**
 * Issue #1136: a guest's code is checked against their own request first, with nothing between the app's own
 * AuthContext and the servers replaced: Supabase Auth, PostgREST, and a Postgres with Auth's own tables and every
 * migration. Only the mailbox (an SMTP server here) and the phone (a page with its storage) are stand-ins.
 *
 * It shows that the migration reads the code the way Auth stores it, which no other test can. Auth isn't in the
 * usual places, so it runs only with GOTRUE_BIN: build github.com/supabase/auth at the version production runs
 * (`go build -o gotrue .`). Run it before a new version of Auth is relied on. Passed with v2.201.0.
 */

const AUTH_BIN = process.env.GOTRUE_BIN
if (AUTH_BIN && !existsSync(AUTH_BIN)) throw new Error(`GOTRUE_BIN: no file at ${AUTH_BIN}`)
const skip = missingPrograms("a guest's code wasn't") || (AUTH_BIN ? false : "NOT RUN, a guest's code wasn't checked against a real Auth server here: needs GOTRUE_BIN")

/** The phone: one page, whose storage outlives the app. */
const store = new Map<string, string>()
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, {
  localStorage, document: page, BroadcastChannel: undefined,
  window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page, HTMLIFrameElement: class {} }),
})

test("a guest's code is checked against their own request first, on real servers", { skip }, async (t) => {
  const mails: { to: string; code: string }[] = []
  const smtp = createTcpServer((socket) => {
    let [buffer, to, inBody] = ['', '', false]
    socket.on('error', () => {})
    socket.write('220 test\r\n')
    socket.on('data', (data) => {
      buffer += data
      for (;;) {
        const end = buffer.indexOf(inBody ? '\r\n.\r\n' : '\r\n')
        if (end < 0) return
        const text = buffer.slice(0, end)
        buffer = buffer.slice(end + (inBody ? 5 : 2))
        if (inBody) mails.push({ to, code: /Code: (\d{6})</.exec(text)?.[1] ?? '' })
        if (/^rcpt to:/i.test(text) && !inBody) to = /<(.*)>/.exec(text)![1]!
        const starts: boolean = !inBody && /^data/i.test(text)
        socket.write(starts ? '354 go on\r\n' : !inBody && /^quit/i.test(text) ? '221 bye\r\n' : '250 ok\r\n')
        inBody = starts
      }
    })
  })
  await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve))
  t.after(() => void smtp.close())
  // Auth's own emails have only a link; ours have the code (mobile/STORE_RELEASE.md).
  const templates = createHttpServer((_, answer) => void answer.end('<p>Code: {{ .Token }}</p>'))
  await new Promise<void>((resolve) => templates.listen(0, '127.0.0.1', resolve))
  t.after(() => void (templates.closeAllConnections(), templates.close()))
  const nextCode = async (to: string, before: number) => {
    await until(() => mails.slice(before).some((mail) => mail.to === to), `The email to ${to}`)
    const { code } = mails.slice(before).find((mail) => mail.to === to)!
    assert.match(code, /^\d{6}$/)
    return code
  }

  const authPort = await freePort()
  const env = (dbPort: number, more: Record<string, string> = {}) => ({
    GOTRUE_JWT_SECRET: SECRET, GOTRUE_JWT_EXP: '3600', GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
    GOTRUE_DB_DRIVER: 'postgres', DB_NAMESPACE: 'auth', DATABASE_URL: `postgres://supabase_auth_admin@127.0.0.1:${dbPort}/postgres?sslmode=disable`,
    GOTRUE_API_HOST: '127.0.0.1', PORT: String(authPort), API_EXTERNAL_URL: `http://127.0.0.1:${authPort}`, GOTRUE_SITE_URL: 'http://localhost', GOTRUE_LOG_LEVEL: 'error',
    GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'false', GOTRUE_MAILER_OTP_LENGTH: '6', GOTRUE_MAILER_OTP_EXP: '3600',
    GOTRUE_SMTP_HOST: '127.0.0.1', GOTRUE_SMTP_PORT: String((smtp.address() as AddressInfo).port), GOTRUE_SMTP_ADMIN_EMAIL: 'test@example.com', GOTRUE_SMTP_MAX_FREQUENCY: '1ms',
    ...Object.fromEntries(['EMAIL_SENT', 'ANONYMOUS_USERS', 'VERIFY', 'TOKEN_REFRESH', 'OTP'].map((limit) => [`GOTRUE_RATE_LIMIT_${limit}`, '100000'])),
    ...Object.fromEntries(['CONFIRMATION', 'RECOVERY', 'EMAIL_CHANGE'].map((email) => [`GOTRUE_MAILER_TEMPLATES_${email}`, `http://127.0.0.1:${(templates.address() as AddressInfo).port}/`])),
    ...more,
  })
  const [, ...files] = schemaFiles().map(({ sql }) => sql)
  const api = await startApi([
    `${ROLES} alter role supabase_auth_admin login createrole; alter role supabase_auth_admin set search_path = auth; create schema auth authorization supabase_auth_admin; grant create on database postgres to supabase_auth_admin;`,
    (dbPort) => void execFileSync(AUTH_BIN!, ['migrate'], { env: env(dbPort), stdio: 'pipe' }),
    STORAGE_AND_GRANTS,
    ...files,
  ])
  t.after(() => api.stop())
  const startAuth = async (more?: Record<string, string>) => {
    const server = spawn(AUTH_BIN!, ['serve'], { env: env(api.dbPort, more), stdio: 'ignore' })
    await until(() => fetch(`http://127.0.0.1:${authPort}/health`).then((r) => r.ok, () => false), 'Supabase Auth')
    return () => new Promise<void>((resolve) => void (server.once('exit', () => resolve()), server.kill('SIGKILL')))
  }
  let stopAuth = await startAuth()
  t.after(() => stopAuth())

  /** What the app sent to these, as path and body. */
  const sent: { path: string; body: Record<string, unknown> }[] = []
  /** The next request to this path does its work, but its answer never arrives. */
  let lost = ''
  const plainFetch = globalThis.fetch
  const route = (url: string) => url.replace(/^https:\/\/fakeproj\.supabase\.co\/auth\/v1/, `http://127.0.0.1:${authPort}`).replace(/^https:\/\/fakeproj\.supabase\.co\/rest\/v1/, api.url)
  const send = (input: RequestInfo | URL, init?: RequestInit) => plainFetch(route(String(input)), init)
  globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(String(input))
    if (/\/(verify|is_my_email_code)$/.test(pathname)) sent.push({ path: pathname.split('/').at(-1)!, body: JSON.parse(String(init!.body)) as Record<string, unknown> })
    const answer = await send(input, init)
    if (!lost || !pathname.endsWith(lost)) return answer
    lost = ''
    throw new TypeError('Failed to fetch')
  }
  t.after(() => void (globalThis.fetch = plainFetch))

  const vite = await createServer({
    configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
    define: { __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"' },
  })
  t.after(() => vite.close())
  const context = (await vite.ssrLoadModule('/src/context/AuthContext.tsx')) as typeof import('../src/context/AuthContext.tsx')
  const { getSupabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase.ts')
  const { createRoot } = await import('react-dom/client')
  const settled = () => new Promise((resolve) => setTimeout(resolve, 150))

  let close = () => {}
  // A test that failed leaves its app open, and that would keep this process running.
  t.afterEach(() => close())

  /** The app, opened by someone new who taps "Try it first". */
  async function openGuest() {
    await getSupabase().auth.signOut({ scope: 'local' }).catch(() => {})
    store.clear()
    let auth: ReturnType<typeof useAuth> | null = null
    const Probe = () => ((auth = context.useAuth()), null)
    const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }) as never)
    close = () => root.unmount()
    root.render(createElement(context.AuthProvider, null, createElement(Probe)))
    await settled()
    assert.deepEqual(await auth!.continueAsGuest(), { status: 'ok' })
    await settled()
    assert.equal(auth!.isGuest, true)
    sent.length = 0
    return { get auth() { return auth! }, id: auth!.user!.id, }
  }
  /** Another guest, on a phone of their own. */
  async function another() {
    const kept = new Map<string, string>()
    const { auth } = createClient('https://fakeproj.supabase.co', 'eyJfake', {
      auth: { flowType: 'pkce', autoRefreshToken: false, storageKey: `other-${crypto.randomUUID()}`, storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) } },
      global: { fetch: send },
    })
    const { data, error } = await auth.signInAnonymously()
    assert.equal(error, null)
    return { id: data.user!.id, save: (email: string) => auth.updateUser({ email, password: 'secret-other' }).then((answer) => assert.equal(answer.error, null)) }
  }
  const account = (id: string) => api.sql(`select coalesce(email, '') || '|' || is_anonymous from auth.users where id = '${id}'`)
  const signsIn = async (email: string, password: string) => {
    const answer = await plainFetch(`http://127.0.0.1:${authPort}/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return ((await answer.json()) as { user?: { id: string } }).user?.id
  }
  const verified = () => sent.filter(({ path }) => path === 'verify').map(({ body }) => body.token)
  let addresses = 0

  for (const own of ['first', 'last']) await t.test(`checked first, then saved with the password they typed (${own === 'first' ? 1 : 2} of 2)`, async () => {
    const email = `gus${++addresses}@example.com`
    const [app, other] = [await openGuest(), await another()]
    const codes: Record<string, string> = {}
    const ask = async (who: string, save: () => Promise<unknown>) => {
      const before = mails.length
      await save()
      codes[who] = await nextCode(email, before)
    }
    const mine = () => ask('mine', async () => assert.deepEqual(await app.auth.saveGuestWithEmail(email, 'secret-gus', 'Gus'), { error: null, needsConfirmation: true }))
    const theirs = () => ask('theirs', () => other.save(email))
    for (const step of own === 'first' ? [mine, theirs] : [theirs, mine]) await step()
    await settled()
    assert.notEqual(codes.mine, codes.theirs)

    assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, codes.theirs!), { status: 'error', message: RESET_CODE_FAILED })
    await settled()
    assert.deepEqual([verified(), account(other.id), account(app.id)], [[], '|true', '|true'])
    assert.deepEqual([app.auth.isGuest, app.auth.user?.id, app.auth.emailCode?.email], [true, app.id, email])

    assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, codes.mine!), { status: 'ok' })
    await settled()
    assert.deepEqual([verified(), account(other.id), account(app.id)], [[codes.mine], '|true', `${email}|false`])
    assert.deepEqual([app.auth.isGuest, app.auth.user?.id, app.auth.user?.email], [false, app.id, email])
    assert.deepEqual([await signsIn(email, 'secret-gus'), await signsIn(email, 'secret-other')], [app.id, undefined])
  })

  await t.test('after five tries a code is refused; a new one works', async () => {
    const email = `gus${++addresses}@example.com`
    const app = await openGuest()
    let before = mails.length
    await app.auth.saveGuestWithEmail(email, 'secret-gus')
    const code = await nextCode(email, before)
    const wrong = code === '000000' ? '000001' : '000000'
    for (const digits of [...Array(5).fill(wrong), code]) assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, digits), { status: 'error', message: RESET_CODE_FAILED })
    assert.deepEqual(verified(), [])
    before = mails.length
    assert.deepEqual(await app.auth.sendEmailCode('guest_save', email), { status: 'ok' })
    assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, await nextCode(email, before)), { status: 'ok' })
    await settled()
    assert.deepEqual([app.auth.isGuest, account(app.id)], [false, `${email}|false`])
  })

  await t.test('a code accepted without its answer arriving still ends in a saved account', async () => {
    const email = `gus${++addresses}@example.com`
    const app = await openGuest()
    const before = mails.length
    await app.auth.saveGuestWithEmail(email, 'secret-gus')
    const code = await nextCode(email, before)
    lost = '/verify'
    assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, code), { status: 'error', message: COULD_NOT_REACH })
    assert.deepEqual([app.auth.isGuest, account(app.id)], [true, `${email}|false`])
    assert.deepEqual(await app.auth.verifyEmailCode('guest_save', email, code), { status: 'ok' })
    await settled()
    assert.deepEqual([verified(), app.auth.isGuest, app.auth.user?.id, await signsIn(email, 'secret-gus')], [[code], false, app.id, app.id])
  })

  await t.test('sign-up and reset codes work as before, and never ask for the check', async () => {
    const email = `ann${++addresses}@example.com`
    const app = await openGuest()
    await app.auth.signOut()
    await settled()
    let before = mails.length
    assert.deepEqual(await app.auth.signUp(email, 'secret-ann', 'Ann'), { status: 'ok', needsConfirmation: true })
    assert.deepEqual(await app.auth.verifyEmailCode('signup', email, await nextCode(email, before)), { status: 'ok' })
    await settled()
    assert.deepEqual([app.auth.user?.email, app.auth.passwordPending], [email, false])
    await app.auth.signOut()
    before = mails.length
    assert.deepEqual(await app.auth.sendPasswordReset(email), { status: 'ok' })
    assert.deepEqual(await app.auth.verifyResetCode(email, await nextCode(email, before)), { status: 'ok' })
    await settled()
    assert.equal(app.auth.passwordRecovery, true)
    assert.deepEqual(sent.map(({ path, body }) => [path, body.type]), [['verify', 'email'], ['verify', 'recovery']])
  })

  await t.test('with "Confirm email" off a guest is saved at once, without a code, with the migration or not', async () => {
    await stopAuth()
    stopAuth = await startAuth({ GOTRUE_MAILER_AUTOCONFIRM: 'true' })
    for (const migration of [true, false]) {
      if (!migration) api.sql('drop function public.is_my_email_code(text); drop table private.email_code_tries;')
      const email = `gus${++addresses}@example.com`
      const app = await openGuest()
      const before = mails.length
      assert.deepEqual(await app.auth.saveGuestWithEmail(email, 'secret-gus', 'Gus'), { error: null, needsConfirmation: false })
      await settled()
      assert.deepEqual([app.auth.isGuest, app.auth.user?.id, account(app.id), await signsIn(email, 'secret-gus')], [false, app.id, `${email}|false`, app.id])
      assert.deepEqual([sent, mails.length], [[], before])
      close()
    }
  })
})
