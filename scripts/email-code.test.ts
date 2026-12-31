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
import { COULD_NOT_REACH, EMAIL_NOT_CONFIRMED, GUEST_FAILED, RESET_CODE_FAILED, friendlyEmailCodeError, isSamePassword } from '../src/lib/supabaseConfig.ts'
import { confirmEmail } from './harness/confirmEmail.mjs'

const CODE = 'decanti.email-code.v1'
const SESSION = 'sb-fakeproj-auth-token'
const store = new Map<string, string>()
let full = false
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
  if (url.endsWith('/auth/v1/settings')) return Response.json({})
  if (url.endsWith('/rpc/claim_signup_event')) {
    const { sub } = JSON.parse(Buffer.from(headers.authorization!.split('.')[1]!, 'base64url').toString()) as { sub: string }
    const first = !claimed.has(sub)
    claimed.add(sub)
    return Response.json(first)
  }
  if (url.endsWith('/logout')) return new Response(null, { status: 204 })
  const answer = mail.handle({ method: init?.method ?? 'GET', url, headers, body: init?.body ? JSON.parse(String(init.body)) : null })
  if (!answer) throw new TypeError('Failed to fetch')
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
/** A guest's phone. */
async function openGuest(options: Parameters<typeof confirmEmail>[0] = {}) {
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

test('the password last typed is the one that works, though the server keeps the first (criterion 2)', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'first-one')
  mail.minute()
  // As if the first try was a while ago, on another phone.
  app.close()
  store.clear()
  const again = await open()
  assert.equal((await again.auth.signUp('ann@example.com', 'second-one')).needsConfirmation, true)
  assert.equal(mail.find('ann@example.com')!.password, 'first-one')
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

test('a guest who mistyped tries another address with the same password (criterion 5)', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gsu@example.com', 'secret-gus')
  assert.match((await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')).error!, /Too many tries/, 'one email a minute, whatever the address')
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
  assert.deepEqual([mail.asked.map((one) => one.what), names(), app.auth.emailCode, kept()], [['POST signup', 'POST signup'], ['signed_up'], null, null])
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
})
