/**
 * Confirming an email address with a code (#931): the app's real AuthProvider, Supabase client and analytics
 * over a stand-in server that follows Supabase's own rules (scripts/harness/confirmEmail.mjs). What a person
 * sees is checked in scripts/harness/checks/email-code-*.mjs.
 */
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { createServer } from 'vite'
import type { useAuth } from '../src/context/AuthContext.tsx'
import type { AnalyticsEvent } from '../src/lib/analytics.ts'
import { COULD_NOT_REACH, EMAIL_NOT_CONFIRMED, GUEST_FAILED, RESET_CODE_FAILED, friendlyEmailCodeError, isSamePassword, secondsUntilNextEmail } from '../src/lib/supabaseConfig.ts'
import { confirmEmail } from './harness/confirmEmail.mjs'

const CODE = 'decanti.email-code.v1'
const PENDING = 'decanti.choose-password.v1'
const SESSION = 'sb-fakeproj-auth-token'
const store = new Map<string, string>()
let full = false
/** Requests of this method take a while. */
let slow = ''
/** Requests of this method are never answered, not even by being given up. */
let silent = ''
/** Requests whose address ends like this get the answer the server had at once, but only when `until` has passed. */
let held: { path: string; until: Promise<unknown> } | null = null
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full && k === CODE) throw new Error('QuotaExceededError')
    store.set(k, v)
  },
  removeItem: (k: string) => void store.delete(k),
}
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, {
  localStorage, document: page, BroadcastChannel: undefined,
  window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page, HTMLIFrameElement: class {} }),
})

type Mail = ReturnType<typeof confirmEmail>
let mail: Mail
/** Accounts whose one `signed_up` was given out, as claim_signup_event keeps them. */
const claimed = new Set<string>()
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  const headers = Object.fromEntries(new Headers(init?.headers))
  if (navigator.onLine === false) throw new TypeError('Failed to fetch')
  if (url.endsWith('/auth/v1/settings')) return Response.json({})
  if (url.endsWith('/rpc/claim_signup_event')) {
    const { sub } = JSON.parse(Buffer.from(headers.authorization!.split('.')[1]!, 'base64url').toString()) as { sub: string }
    const first = !claimed.has(sub)
    claimed.add(sub)
    return Response.json(first)
  }
  if (init?.method === silent) await new Promise(() => {})
  if (init?.method === slow) await new Promise((resolve) => setTimeout(resolve, 300))
  if (url.endsWith('/logout')) return new Response(null, { status: 204 })
  const answer = mail.handle({ method: init?.method ?? 'GET', url, headers, body: init?.body ? JSON.parse(String(init.body)) : null })
  if (!answer) throw new TypeError('Failed to fetch')
  if (held && url.endsWith(held.path)) await held.until
  return Response.json(answer.body, { status: answer.status })
}

const seen: AnalyticsEvent[] = []
const none = () => {}
/** PostHog itself, replaced: only what the app captures counts here. */
Object.assign(globalThis, { fakePostHog: { init: none, register: none, identify: none, reset: none, setPersonProperties: none, captureException: none, capture: (name: string, props: object) => seen.push({ name, props } as AnalyticsEvent) } })
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
  define: {
    __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"', 'import.meta.env.VITE_POSTHOG_KEY': '"phc_fake"',
  },
  plugins: [{
    name: 'fake-posthog', enforce: 'pre',
    transform: (code: string, id: string) => (id.endsWith('/lib/analytics.ts') ? code.replace("import('posthog-js')", 'Promise.resolve({ default: globalThis.fakePostHog })') : undefined),
  }],
})
after(() => vite.close())
const context = (await vite.ssrLoadModule('/src/context/AuthContext.tsx')) as typeof import('../src/context/AuthContext.tsx')
const { getSupabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase.ts')
const { createRoot } = await import('react-dom/client')
const later = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))

/** Opens the app: whatever the phone kept is there, and nothing from memory. */
async function open() {
  let auth: ReturnType<typeof useAuth> | null = null
  const Probe = () => ((auth = context.useAuth()), null)
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }) as never)
  root.render(createElement(context.AuthProvider, null, createElement(Probe)))
  await later()
  return { get auth() { return auth! }, close: () => root.unmount() }
}
const GUEST = { id: 'guest-1', aud: 'authenticated', email: '', is_anonymous: true, app_metadata: {}, user_metadata: {}, identities: [], created_at: '' }
let guests = 0
/** A guest's phone. Someone new each time: a saved account never becomes a guest's again. */
async function openGuest(options: Parameters<typeof confirmEmail>[0] = {}) {
  GUEST.id = `guest-${++guests}`
  mail = confirmEmail({ user: GUEST, clock: Date.now, ...options })
  const { body } = mail.routes['POST /auth/v1/token']({ method: 'POST', url: 'https://x.test/auth/v1/token?grant_type=refresh_token', headers: {}, body: { refresh_token: `mail.${GUEST.id}.0` } })
  store.set(SESSION, JSON.stringify(body))
  mail.asked.length = 0
  return open()
}
const names = () => seen.map((event) => event.name).filter((name) => /^(signed_up|email_code)/.test(name))
const kept = () => JSON.parse(store.get(CODE) ?? 'null') as { flow: string; email: string; closed?: true } | null
const asked = (what: string) => mail.asked.filter((one) => one.what === what).map((one) => one.body)

beforeEach(async () => {
  full = false
  slow = ''
  silent = ''
  held = null
  await getSupabase().auth.initialize()
  await getSupabase().auth.signOut({ scope: 'local' }).catch(() => {})
  store.clear()
  seen.length = 0
  claimed.clear()
  mail = confirmEmail({ clock: Date.now })
})

test('a sign-up waits for its code, which signs in; signed_up is sent once, at the code (criteria 1, 2, 8, 9)', async () => {
  const app = await open()
  const result = await app.auth.signUp('Ann@Example.com', 'secret-ann', 'Ann')
  assert.deepEqual(result, { status: 'ok', needsConfirmation: true })
  await later()
  assert.deepEqual([app.auth.user, app.auth.emailCode?.email, names()], [null, 'Ann@Example.com', ['email_code_sent']])
  assert.doesNotMatch(store.get(CODE)!, /secret/, 'the password is never kept on the phone')

  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'Ann@Example.com', '000000'), { status: 'error', message: RESET_CODE_FAILED })
  assert.deepEqual(names(), ['email_code_sent'])
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'Ann@Example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.equal(app.auth.user?.email, 'ann@example.com')
  assert.deepEqual([app.auth.emailCode, kept()], [null, null])
  assert.deepEqual(names().sort(), ['email_code_sent', 'email_code_verified', 'signed_up'])
  assert.doesNotMatch(JSON.stringify(seen), /example\.com/i, 'no address in an event')
  assert.deepEqual(seen.filter((event) => event.name.startsWith('email_code')).map((event) => event.props), [{ flow: 'signup' }, { flow: 'signup' }])
  app.close()
})

test('an abandoned sign-up sends no signed_up, also after a restart (criteria 4, 8)', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  app.close()
  const again = await open()
  assert.deepEqual([again.auth.emailCode?.flow, again.auth.emailCode?.email], ['signup', 'ann@example.com'])
  again.auth.setEmailCodeOpen(false)
  await later()
  assert.deepEqual([again.auth.emailCode, kept(), names()], [null, null, ['email_code_sent']])
  again.close()
})

test('the password last typed is the one that works (criterion 2)', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'first-one')
  mail.minute()
  app.close()
  store.clear()
  const again = await open()
  assert.equal((await again.auth.signUp('ann@example.com', 'second-one')).needsConfirmation, true)
  await again.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!)
  await later()
  assert.equal(mail.find('ann@example.com')!.password, 'second-one')
  again.close()
})

test('an address that has an account gets the same answer as a new one, and no code (spec: What the person sees)', async () => {
  mail = confirmEmail({ clock: Date.now, taken: { 'old@example.com': 'theirs' } })
  const app = await open()
  assert.deepEqual(await app.auth.signUp('old@example.com', 'secret-ann'), { status: 'ok', needsConfirmation: true })
  assert.deepEqual([await app.auth.sendEmailCode('signup', 'old@example.com'), mail.sent], [{ status: 'ok' }, []])
  app.close()
})

test('back to the same address within a minute asks for nothing; a new address replaces the old one (criterion 5)', async () => {
  const app = await open()
  await app.auth.signUp('anne@example.com', 'secret-ann')
  app.auth.setEmailCodeOpen(false)
  assert.deepEqual(await app.auth.signUp('Anne@example.com', 'secret-two'), { status: 'ok', needsConfirmation: true })
  assert.equal(asked('POST signup').length, 1)
  await app.auth.signUp('ann@example.com', 'secret-ann')
  await later()
  assert.deepEqual([kept()?.email, mail.sent.map((one) => one.to)], ['ann@example.com', ['anne@example.com', 'ann@example.com']])
  app.close()
})

test('signing in before the code is entered says so, and that password is kept for after it', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  assert.deepEqual(await app.auth.signIn('ann@example.com', 'secret-ann'), { status: 'error', message: EMAIL_NOT_CONFIRMED })
  mail.minute()
  assert.deepEqual(await app.auth.sendEmailCode('signup', 'ann@example.com'), { status: 'ok' })
  assert.deepEqual(asked('POST resend').map((body) => [body.type, body.email]), [['signup', 'ann@example.com']])
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  app.close()
})

test('no connection, a limit and a failed send each say so, and none reads as a wrong code (criterion 3)', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  const verify = () => app.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!)
  const cases: [Mail['next'][string], RegExp][] = [
    [null, /Couldn't reach Decanti/],
    [{ status: 429, body: { code: 'over_request_rate_limit', message: 'Request rate limit reached' } }, /Too many tries/],
    [{ status: 500, body: { code: 'unexpected_failure', message: 'Database error finding user' } }, /^That didn't work\. Try again in a moment\.$/],
  ]
  for (const [answer, says] of cases) {
    mail.next['POST verify'] = answer
    const result = await verify()
    assert.match(result.status === 'error' ? result.message : '', says)
  }
  assert.match(JSON.stringify(await app.auth.sendEmailCode('signup', 'ann@example.com')), /Too many tries/)
  mail.next['POST resend'] = { status: 500, body: { code: 'unexpected_failure', message: 'Error sending confirmation email' } }
  assert.match(JSON.stringify(await app.auth.sendEmailCode('signup', 'ann@example.com')), /couldn't send the email/)
  assert.deepEqual(names(), ['email_code_sent'], 'a send that failed is not counted')
  assert.deepEqual(await verify(), { status: 'ok' })
  app.close()
})

test('a code taken without its answer arriving still signs the person in', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  const code = mail.code('ann@example.com')!
  mail.next['POST verify'] = 'lost'
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', code), { status: 'error', message: COULD_NOT_REACH })
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', '000000'), { status: 'error', message: RESET_CODE_FAILED }, 'other digits are still wrong')
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', code), { status: 'ok' })
  await later()
  assert.equal(app.auth.user?.email, 'ann@example.com')
  app.close()
})

test("a guest's code taken without its answer arriving still saves the account", async () => {
  const guest = await openGuest()
  await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const theirs = mail.code('gus@example.com')!
  mail.next['POST verify'] = 'lost'
  await guest.auth.verifyEmailCode('guest_save', 'gus@example.com', theirs)
  assert.equal(guest.auth.isGuest, true)
  assert.deepEqual(await guest.auth.verifyEmailCode('guest_save', 'gus@example.com', theirs), { status: 'ok' })
  await later()
  assert.deepEqual([guest.auth.isGuest, guest.auth.user?.id], [false, GUEST.id])
  guest.close()
})

test('a guest stays the same guest until the code, then the same person with a login (criteria 1, 6, 8, 9)', async () => {
  const app = await openGuest()
  assert.deepEqual(names(), ['signed_up'], 'counted when they became a guest')
  assert.deepEqual(await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus', 'Gus'), { error: null, needsConfirmation: true })
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, app.auth.emailCode?.email], [true, GUEST.id, 'gus@example.com'])
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, app.auth.user?.email, app.auth.emailCode, kept()], [false, GUEST.id, 'gus@example.com', null, null])
  assert.deepEqual(names(), ['signed_up', 'email_code_sent', 'email_code_verified'])
  assert.equal(mail.find('gus@example.com')!.password, 'secret-gus')
  app.close()
})

const storedUser = () => (JSON.parse(store.get(SESSION)!) as { user: { is_anonymous?: boolean; email?: string } }).user
/** The guest's app closed on the code screen and opened again, with its launch renewal still on its way. */
async function reopenedWithRenewalWaiting() {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  app.close()
  let answer = () => {}
  held = { path: 'grant_type=refresh_token', until: new Promise<void>((resolve) => (answer = resolve)) }
  mail.asked.length = 0
  const again = await open()
  assert.deepEqual([again.auth.isGuest, asked('POST token').length], [true, 1], 'the launch is renewing the session')
  return { app: again, answer }
}

test("a code entered while the app is still starting saves the account: the launch's renewal, ending later, doesn't bring the guest back", async () => {
  const { app, answer } = await reopenedWithRenewalWaiting()
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!), { status: 'ok' })
  await later()
  assert.equal(app.auth.isGuest, false)
  answer()
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.email, app.auth.emailCode, storedUser().is_anonymous], [false, 'gus@example.com', null, false])
  app.close()
})

test("a guest's change sent before the code and answered after it doesn't bring the guest back, on the phone either", async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  let answer = () => {}
  held = { path: '/auth/v1/user', until: new Promise<void>((resolve) => (answer = resolve)) }
  const change = getSupabase().auth.updateUser({ data: { analytics_opt_out: true } })
  await later()
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!), { status: 'ok' })
  // Only the change is answered: setting the password after the code would hide what it left on the phone.
  held = { path: '/auth/v1/user', until: new Promise(() => {}) }
  answer()
  await change
  await later()
  assert.deepEqual([app.auth.isGuest, storedUser().is_anonymous, storedUser().email], [false, false, 'gus@example.com'])
  app.close()
})

test('a sign-up reopened on its code screen has no renewal on its way that could undo the code', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  app.close()
  mail.asked.length = 0
  const again = await open()
  assert.deepEqual(mail.asked, [])
  assert.deepEqual(await again.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([again.auth.user?.email, again.auth.loading], ['ann@example.com', false])
  again.close()
})

test('a guest who mistyped tries another address with the same password (criterion 5)', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')
  mail.wait(20)
  const refused = await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  assert.deepEqual([refused.needsConfirmation, refused.waitSeconds], [false, 40], 'one email a minute, whatever the address')
  await later()
  assert.equal(app.auth.emailCode, null, 'the mistyped address is not offered any more')
  // It was right after all: its code still works.
  assert.equal((await app.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')).needsConfirmation, true)
  await later()
  assert.equal(app.auth.emailCode?.email, 'gsu@example.com')
  mail.minute()
  assert.deepEqual(await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus'), { error: null, needsConfirmation: true })
  await later()
  assert.equal(app.auth.emailCode?.email, 'gus@example.com')
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gsu@example.com', mail.code('gsu@example.com')!), { status: 'error', message: RESET_CODE_FAILED })
  // "Send a new code" asks for the save again: the ordinary resend does nothing for a guest.
  mail.minute()
  await app.auth.sendEmailCode('guest_save', 'gus@example.com')
  assert.deepEqual([asked('POST resend'), asked('PUT user').at(-1).email, asked('PUT user').at(-1).password], [[], 'gus@example.com', undefined])
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!), { status: 'ok' })
  app.close()
})

test('a mistyped address stays out of the way after a restart, though the server still has it', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  app.close()
  const again = await open()
  assert.deepEqual([again.auth.user?.new_email, again.auth.emailCode], ['gsu@example.com', null])
  again.close()
})

/** Signing in with these, from nothing: which of them work. */
const worksWith = (email: string, ...passwords: string[]) => passwords.filter((password) => mail.handle({ method: 'POST', url: 'https://x.test/auth/v1/token?grant_type=password', headers: {}, body: { email, password } })!.status === 200)
/** Signed up twice, a minute apart, the second time with 'secret-two' in this app. */
async function signedUpTwice() {
  mail.handle({ method: 'POST', url: 'https://x.test/auth/v1/signup', headers: {}, body: { email: 'ann@example.com', password: 'secret-one' } })
  mail.minute()
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-two')
  await later()
  return app
}
const enter = async (app: Awaited<ReturnType<typeof open>>, code = mail.code('ann@example.com')!, email = 'ann@example.com') => {
  const result = await app.auth.verifyEmailCode('signup', email, code)
  await later()
  return result
}
const failed = { status: 500, body: { code: 'unexpected_failure', message: 'Database error' } }
/** Each request of a kind fails until `mail.next` is put back. */
const always = (what: string, answer: Mail['next'][string]) => {
  const plain = mail.next
  mail.next = new Proxy(plain, { get: (all, key) => (key === what ? answer : Reflect.get(all, key)), deleteProperty: () => true })
  return () => void (mail.next = plain)
}

test('after a restart the code asks for a password before the app opens, until one is chosen; only that one works', async () => {
  const app = await signedUpTwice()
  app.close()
  const again = await open()
  assert.equal(again.auth.passwordPending, false)
  assert.deepEqual(await enter(again), { status: 'ok' })
  assert.deepEqual([again.auth.user?.email, again.auth.passwordPending], ['ann@example.com', true])
  again.close()
  // Closed there: still asked.
  const third = await open()
  assert.equal(third.auth.passwordPending, true)
  // Its answer gets lost; the same one again is fine.
  mail.next['PUT user'] = 'lost'
  assert.equal(await third.auth.updatePassword('secret-three'), COULD_NOT_REACH)
  await later()
  assert.equal(third.auth.passwordPending, true)
  assert.equal(await third.auth.updatePassword('secret-three'), null)
  await later()
  assert.deepEqual([third.auth.passwordPending, third.auth.passwordRecovery], [false, true], 'the screen says it was saved')
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two', 'secret-three'), ['secret-three'])
  assert.ok(!seen.some((event) => event.name === 'password_reset_completed'))
  third.close()
  const last = await open()
  assert.deepEqual([last.auth.user?.email, last.auth.passwordPending], ['ann@example.com', false])
  last.close()
})

test('the typed password is set before the app opens; when that fails twice, it asks for one', async () => {
  const app = await signedUpTwice()
  const back = always('PUT user', failed)
  assert.deepEqual(await enter(app), { status: 'ok' })
  // Two tries for the typed one, then only ones nobody knows: two, and two more once the account is open.
  const tries = asked('PUT user').map(({ password }) => password === 'secret-two')
  assert.deepEqual([tries.slice(0, 4), tries.slice(4).includes(true)], [[true, true, false, false], false])
  assert.deepEqual([app.auth.passwordPending, app.auth.loading], [true, false])
  back()
  assert.equal(await app.auth.updatePassword('secret-three'), null)
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two', 'secret-three'), ['secret-three'])
  app.close()
})

test('while the typed password is being set the app is still loading', async () => {
  const app = await signedUpTwice()
  slow = 'PUT'
  const entering = enter(app)
  await later(100)
  assert.deepEqual([app.auth.user?.email, app.auth.loading, worksWith('ann@example.com', 'secret-one')], ['ann@example.com', true, ['secret-one']])
  await entering
  assert.deepEqual([app.auth.loading, app.auth.passwordPending], [false, false])
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two'), ['secret-two'])
  app.close()
})

for (const restart of [false, true]) {
  test(`an accepted code whose answer got lost${restart ? ', then a restart,' : ''} ends with a password set here, not with "wrong code"`, async () => {
    let app = await signedUpTwice()
    const code = mail.code('ann@example.com')!
    mail.next['POST verify'] = 'lost'
    assert.deepEqual(await enter(app, code), { status: 'error', message: COULD_NOT_REACH })
    if (restart) {
      app.close()
      app = await open()
    }
    assert.deepEqual(await enter(app, '000000'), { status: 'error', message: RESET_CODE_FAILED }, 'other digits are still wrong')
    // Another code comes by itself, and one asked for by hand works too.
    assert.deepEqual(await enter(app, code), { status: 'ok', newCode: true })
    assert.equal(app.auth.user, null)
    mail.minute()
    assert.deepEqual(await app.auth.sendEmailCode('signup', 'ann@example.com'), { status: 'ok' })
    if (restart) {
      app.close()
      app = await open()
    }
    assert.deepEqual(await enter(app), { status: 'ok' })
    assert.deepEqual([app.auth.user?.email, app.auth.passwordPending, app.auth.passwordRecovery], ['ann@example.com', restart, false])
    if (restart) assert.equal(await app.auth.updatePassword('secret-two'), null)
    assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two'), ['secret-two'])
    assert.equal(names().filter((name) => name === 'email_code_verified').length, 1)
    app.close()
  })
}

test('signing out is a way out of choosing a password, and a reset asks for it again', async () => {
  const app = await signedUpTwice()
  app.close()
  const again = await open()
  await enter(again)
  await again.auth.signOut()
  await later()
  assert.deepEqual([again.auth.user, again.auth.passwordPending], [null, false])
  await again.auth.sendPasswordReset('ann@example.com')
  assert.deepEqual(await again.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([again.auth.passwordPending, again.auth.passwordRecovery], [true, true])
  again.close()
})

test('where no other password could be written, signing in with the one it has asks for nothing', async () => {
  const app = await signedUpTwice()
  app.close()
  const again = await open()
  const back = always('PUT user', failed)
  await enter(again)
  await again.auth.signOut()
  await later()
  back()
  assert.deepEqual(await again.auth.signIn('ann@example.com', mail.find('ann@example.com')!.password!), { status: 'ok' })
  await later()
  assert.deepEqual([again.auth.user?.email, again.auth.passwordPending], ['ann@example.com', false])
  again.close()
})

const notes = () => JSON.parse(store.get(PENDING) ?? '{}') as Record<string, string>
/** The account's password is none that anyone typed. */
const nobodyKnows = (email: string) => {
  const { password } = mail.find(email)!
  assert.deepEqual(worksWith(email, 'secret-one', 'secret-two'), [])
  assert.ok(password!.length >= 32 && password!.length <= 72, 'long, and within the server’s limit')
  assert.ok(![...store.values(), JSON.stringify(seen)].some((kept) => kept.includes(password!)), 'never kept on the phone or sent in an event')
  return password!
}
/** Signed up twice, restarted, and the code accepted: the app has no typed password. */
async function acceptedAfterRestart() {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  assert.deepEqual(await enter(app), { status: 'ok' })
  return app
}

/** Neither password typed before the code was accepted opens the account. */
async function refused(app: Awaited<ReturnType<typeof open>>) {
  for (const password of ['secret-one', 'secret-two']) assert.equal((await app.auth.signIn('ann@example.com', password)).status, 'error')
}

test("an accepted code always replaces the account's password", async () => {
  const app = await acceptedAfterRestart()
  assert.equal(app.auth.passwordPending, true)
  await app.auth.signOut()
  await later()
  nobodyKnows('ann@example.com')
  await refused(app)
  // A second person on the same phone, who enters a wrong code and then the right one.
  mail.minute()
  await app.auth.signUp('cat@example.com', 'secret-cat')
  await enter(app, '000000', 'cat@example.com')
  assert.equal(notes()['ann@example.com'], 'replaced', "another's wrong code leaves it")
  assert.deepEqual(await enter(app, mail.code('cat@example.com'), 'cat@example.com'), { status: 'ok' })
  assert.deepEqual([app.auth.user?.email, notes()], ['cat@example.com', { 'ann@example.com': 'replaced' }])
  // Deleting their account clears what is theirs only.
  await app.auth.signOut(undefined, true)
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': 'replaced' })
  await refused(app)
  app.close()

  // A second phone, which has no note.
  store.clear()
  const phone = await open()
  await refused(phone)
  // The owner gets in by "Forgot password?", which asks in its own words.
  mail.minute()
  await phone.auth.sendPasswordReset('ann@example.com')
  assert.deepEqual(await phone.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([phone.auth.user?.email, phone.auth.passwordRecovery, phone.auth.passwordPending], ['ann@example.com', true, false])
  assert.equal(await phone.auth.updatePassword('secret-new'), null)
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two', 'secret-new'), ['secret-new'])
  phone.close()
})

test('two people can each have a password still to choose on one phone', async () => {
  const app = await acceptedAfterRestart()
  await app.auth.signOut()
  await later()
  mail.minute()
  await app.auth.signUp('cat@example.com', 'secret-cat')
  app.close()
  const again = await open()
  await enter(again, mail.code('cat@example.com'), 'cat@example.com')
  assert.deepEqual(notes(), { 'ann@example.com': 'replaced', 'cat@example.com': 'replaced' })
  assert.equal(await again.auth.updatePassword('secret-cat-2'), null)
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': 'replaced' })
  again.close()
})

test("the random password can't be written: still asked, and written when the app opens again", async () => {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  const back = always('PUT user', failed)
  const before = mail.find('ann@example.com')!.password
  assert.deepEqual(await enter(app), { status: 'ok' })
  assert.deepEqual([app.auth.passwordPending, notes(), mail.find('ann@example.com')!.password], [true, { 'ann@example.com': 'accepted' }, before])
  app.close()
  back()
  const again = await open()
  await later()
  assert.deepEqual([again.auth.passwordPending, notes()], [true, { 'ann@example.com': 'replaced' }])
  nobodyKnows('ann@example.com')
  again.close()
  // Once is enough.
  const writes = asked('PUT user').length
  const third = await open()
  await later()
  assert.equal(asked('PUT user').length, writes)
  third.close()
})

test("a password chosen while the random one is still on its way is the one that stays", async () => {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  const back = always('PUT user', failed)
  await enter(app)
  app.close()
  back()
  slow = 'PUT'
  const again = await open()
  assert.equal(await again.auth.updatePassword('secret-three'), null)
  await later(700)
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-three'), ['secret-three'])
  again.close()
})

for (const expired of [false, true]) test(`a password saved just as the signal returns is never replaced by the random one (${expired ? 'expired' : 'valid'} session)`, async () => {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  const back = always('PUT user', failed)
  await enter(app)
  app.close()
  back()
  if (expired) {
    const session = JSON.parse(store.get(SESSION)!) as { access_token: string; expires_at: number }
    const [head, body, sign] = session.access_token.split('.')
    const claims = JSON.parse(Buffer.from(body!, 'base64url').toString()) as { exp: number }
    claims.exp -= 90_000
    store.set(SESSION, JSON.stringify({ ...session, expires_at: claims.exp, access_token: [head, Buffer.from(JSON.stringify(claims)).toString('base64url'), sign].join('.') }))
  }
  let online = false
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  const again = await open()
  await later(300)
  assert.deepEqual([again.auth.away, again.auth.passwordPending], ['offline', true])
  const writes = asked('PUT user').length
  online = true
  slow = 'PUT'
  assert.equal(await again.auth.updatePassword('secret-three'), null)
  window.dispatchEvent(new Event('online'))
  await later(700)
  assert.deepEqual(asked('PUT user').slice(writes).map(({ password }) => password), ['secret-three'], 'nothing else is written')
  assert.deepEqual([worksWith('ann@example.com', 'secret-three'), store.has(PENDING)], [['secret-three'], false])
  again.close()
  delete (navigator as { onLine?: boolean }).onLine
})

for (const [when, happens] of [['the connection returns', () => window.dispatchEvent(new Event('online'))], ['the app is in front again', () => page.dispatchEvent(new Event('visibilitychange'))]] as const) test(`the replacement is retried when ${when}, until it succeeds`, async () => {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  const back = always('PUT user', failed)
  await enter(app)
  app.close()
  const again = await open()
  await later()
  for (let i = 0; i < 2; i++) {
    const before = asked('PUT user').length
    happens()
    await later()
    assert.ok(asked('PUT user').length > before, 'tried again')
    assert.deepEqual(notes(), { 'ann@example.com': 'accepted' })
  }
  back()
  happens()
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': 'replaced' })
  nobodyKnows('ann@example.com')
  const writes = asked('PUT user').length
  happens()
  await later()
  assert.equal(asked('PUT user').length, writes, 'once it succeeded, no more')
  assert.equal(await again.auth.updatePassword('secret-three'), null)
  happens()
  await later()
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-three'), ['secret-three'])
  again.close()
})

test('a save the server never answers ends with the connection message, and signing out does not wait for it', async () => {
  const app = await acceptedAfterRestart()
  silent = 'PUT'
  const began = Date.now()
  assert.equal(await app.auth.updatePassword('secret-three'), COULD_NOT_REACH)
  assert.ok(Date.now() - began < 10_000)
  assert.equal(app.auth.passwordPending, true)
  const saving = app.auth.updatePassword('secret-three')
  await later()
  const left = Date.now()
  await app.auth.signOut()
  await saving
  assert.ok(Date.now() - left < 1_000)
  await later()
  assert.equal(app.auth.user, null)
  app.close()
})

/** What an account's owner does on "Create account" with their own address, then six digits though none were sent. */
async function ownerTriesToSignUp() {
  mail = confirmEmail({ clock: Date.now, taken: { 'ann@example.com': 'theirs-already' } })
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-two')
  await later()
  mail.next['POST verify'] = null
  assert.deepEqual(await enter(app, '123456'), { status: 'error', message: COULD_NOT_REACH })
  return app
}

for (const restart of [false, true]) {
  test(`an existing account is never asked to choose a password${restart ? ', after a restart too' : ''}`, async () => {
    let app = await ownerTriesToSignUp()
    if (restart) {
      app.close()
      app = await open()
    }
    // The same digits again: no email, and nothing of the form reaches the account.
    assert.deepEqual(await enter(app, '123456'), { status: 'error', message: RESET_CODE_FAILED })
    mail.minute()
    await app.auth.sendEmailCode('signup', 'ann@example.com')
    assert.deepEqual([mail.sent, asked('POST recover'), asked('PUT user'), notes()], [[], [], [], {}])
    await app.auth.sendPasswordReset('ann@example.com')
    await app.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!)
    await later()
    assert.deepEqual([app.auth.user?.email, app.auth.passwordPending, app.auth.passwordRecovery], ['ann@example.com', false, true])
    app.close()
  })
}

test('signing up again after an accepted code whose answer got lost keeps what was noted', async () => {
  const app = await signedUpTwice()
  const code = mail.code('ann@example.com')!
  mail.next['POST verify'] = 'lost'
  await enter(app, code)
  app.auth.setEmailCodeOpen(false)
  app.close()
  mail.minute()
  const again = await open()
  await again.auth.signUp('ann@example.com', 'secret-two')
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': 'sent' })
  again.close()
})

test('a wrong code leaves nothing to choose later', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  await enter(app, '000000')
  assert.equal(store.has(PENDING), false)
  app.close()
})

test('Google asks for no password when the account has none, and does when one from the code is still there', async () => {
  for (const [identities, pending] of [[[{ provider: 'google' }], false], [[{ provider: 'email' }, { provider: 'google' }], true]] as const) {
    store.set(PENDING, JSON.stringify({ 'ann@example.com': 'replaced' }))
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const exp = Math.floor(Date.now() / 1000) + 3600
    const user = { ...GUEST, id: 'ann', email: 'ann@example.com', is_anonymous: false, identities }
    mail.people.set('ann', { user, method: 'oauth', confirmed: true, password: null, sentAt: null, code: null })
    store.set(SESSION, JSON.stringify({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: 'ann', exp, amr: [{ method: 'oauth' }] })}.s`, refresh_token: 'mail.ann.0', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }))
    const app = await open()
    assert.deepEqual([app.auth.user?.id, app.auth.passwordPending], ['ann', pending])
    app.close()
    await getSupabase().auth.signOut({ scope: 'local' })
  }
})

test('a sign-up whose answer got lost leads to its code when tried again', async () => {
  const app = await open()
  mail.next['POST signup'] = 'lost'
  assert.deepEqual(await app.auth.signUp('ann@example.com', 'secret-ann'), { status: 'error', message: COULD_NOT_REACH, needsConfirmation: false })
  mail.wait(20)
  assert.deepEqual(await app.auth.signUp('ann@example.com', 'secret-ann'), { status: 'ok', needsConfirmation: true })
  const ago = Date.now() - app.auth.emailCodeSentAt('signup', 'ann@example.com')!
  assert.ok(ago >= 20_000 && ago < 22_000, 'the countdown is of the email that went')
  assert.equal(mail.sent.length, 1)
  assert.deepEqual(await enter(app), { status: 'ok' })
  app.close()
})

test("a guest's save whose answer got lost leads to its code when tried again", async () => {
  const guest = await openGuest()
  mail.next['PUT user'] = 'lost'
  assert.equal((await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')).error, COULD_NOT_REACH)
  // Another address is refused, and that is no code for it.
  assert.equal((await guest.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')).needsConfirmation, false)
  assert.deepEqual(await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus'), { error: null, needsConfirmation: true })
  assert.equal(mail.sent.length, 1)
  assert.deepEqual(await guest.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!), { status: 'ok' })
  guest.close()
})

test('a request that never left is not taken for a code on its way', async () => {
  const guest = await openGuest()
  await guest.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')
  mail.next['PUT user'] = null
  assert.equal((await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')).error, COULD_NOT_REACH)
  assert.equal((await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')).needsConfirmation, false)
  guest.close()
})

test('a guest entering an address that has an account is told, as today (criterion 7)', async () => {
  const app = await openGuest({ taken: { 'old@example.com': 'theirs' } })
  assert.deepEqual(await app.auth.saveGuestWithEmail('old@example.com', 'secret-gus'), { error: 'There is already an account with this email. Sign in instead.', needsConfirmation: false })
  assert.equal(app.auth.emailCode, null)
  app.close()
})

test("a guest's code waits through a restart, open or closed, and without a connection; it is no one else's (criterion 4)", async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  app.close()
  const again = await open()
  assert.deepEqual([again.auth.emailCode?.email, again.auth.emailCode?.closed], ['gus@example.com', undefined])
  again.auth.setEmailCodeOpen(false)
  await later()
  assert.equal(again.auth.emailCode?.closed, true)
  again.close()
  // The phone's note is gone: the server still knows, so the card shows.
  store.delete(CODE)
  const third = await open()
  assert.deepEqual([third.auth.emailCode?.email, third.auth.emailCode?.closed], ['gus@example.com', true])
  await third.auth.signOut()
  await later()
  assert.deepEqual([third.auth.emailCode, kept()], [null, null])
  third.close()
})

test('a guest signing in to an account that was never confirmed enters its code; nothing of it waits on their phone', async () => {
  const app = await openGuest()
  // Made on another phone.
  mail.handle({ method: 'POST', url: 'https://x.test/auth/v1/signup', headers: {}, body: { email: 'ann@example.com', password: 'secret-ann' } })
  mail.minute()
  assert.deepEqual(await app.auth.signIn('ann@example.com', 'secret-ann'), { status: 'error', message: EMAIL_NOT_CONFIRMED })
  await app.auth.sendEmailCode('signup', 'ann@example.com')
  await later()
  assert.deepEqual([kept(), app.auth.emailCode, app.auth.isGuest], [null, null, true])
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([app.auth.user?.email, app.auth.isGuest], ['ann@example.com', false])
  app.close()
})

test('a phone too full to note the new address forgets the old one', async () => {
  const app = await open()
  await app.auth.signUp('anne@example.com', 'secret-ann')
  full = true
  await app.auth.signUp('ann@example.com', 'secret-ann')
  await later()
  assert.deepEqual([app.auth.emailCode?.email, kept()], ['ann@example.com', null])
  app.close()
})

test('signed in another way, a sign-up waiting for its code is dropped', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  mail.people.get(mail.find('ann@example.com')!.user.id)!.confirmed = true
  await getSupabase().auth.signInWithPassword({ email: 'ann@example.com', password: 'secret-ann' })
  await later()
  assert.deepEqual([app.auth.user?.email, app.auth.emailCode, kept()], ['ann@example.com', null, null])
  app.close()
})

test('with the setting off a sign-up is as before: one request, no code, no new event (criterion 10)', async () => {
  mail = confirmEmail({ on: false, clock: Date.now, taken: { 'old@example.com': 'theirs' } })
  const app = await open()
  assert.deepEqual(await app.auth.signUp('old@example.com', 'secret-ann'), { status: 'error', message: 'There is already an account with this email. Sign in instead.', needsConfirmation: false })
  assert.deepEqual(await app.auth.signUp('ann@example.com', 'secret-ann'), { status: 'ok', needsConfirmation: false })
  await later()
  assert.equal(app.auth.user?.email, 'ann@example.com')
  assert.deepEqual([mail.asked.map((one) => one.what), names(), app.auth.emailCode, kept(), app.auth.passwordPending, store.has(PENDING)], [['POST signup', 'POST signup'], ['signed_up'], null, null, false, false])
  app.close()
})

test('with the setting off a guest is saved at once, as before (criterion 10)', async () => {
  const guest = await openGuest({ on: false })
  const before = mail.asked.length
  assert.deepEqual(await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus', 'Gus'), { error: null, needsConfirmation: false })
  await later()
  assert.deepEqual([guest.auth.isGuest, guest.auth.user?.id, mail.asked.slice(before).map((one) => one.what)], [false, GUEST.id, ['PUT user']])
  assert.deepEqual([names(), guest.auth.emailCode, kept()], [['signed_up'], null, null])
  guest.close()
})

test('the words for a code that failed never show the raw message', () => {
  assert.equal(friendlyEmailCodeError({ message: 'Token has expired or is invalid' }), RESET_CODE_FAILED)
  assert.equal(friendlyEmailCodeError({ message: "Unexpected token '<', \"<html>\" is not valid JSON" }), GUEST_FAILED)
  assert.equal(friendlyEmailCodeError({ message: 'HTTP 503' }), GUEST_FAILED)
  assert.equal(friendlyEmailCodeError(null), GUEST_FAILED)
  assert.equal(isSamePassword({ message: 'New password should be different from the old password.' }), true)
  assert.equal(isSamePassword(null), false)
  assert.equal(secondsUntilNextEmail({ message: 'For security purposes, you can only request this after 1 second.' }), 1)
  assert.equal(secondsUntilNextEmail({ message: 'email rate limit exceeded' }), null)
})
