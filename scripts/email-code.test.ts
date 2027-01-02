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
import { CODE_SAVED_NOTHING } from '../src/lib/emailCode.ts'
import { cellarCacheKey, cellarOutboxKey } from '../src/lib/cellarSync.ts'
import { SAVE_WAIT_MS } from '../src/lib/timeLimit.ts'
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
/** The sessions ended on the server, as account and scope. */
const ended: string[] = []
/** The next session stored on the phone is refused, as when it is full. */
let refuseSession = false
let logoutFails = false
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full && k === CODE) throw new Error('QuotaExceededError')
    if (refuseSession && k === SESSION) {
      refuseSession = false
      throw new Error('QuotaExceededError')
    }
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
  if (url.includes('/logout?')) {
    const { sub } = JSON.parse(Buffer.from(headers.authorization!.split('.')[1]!, 'base64url').toString()) as { sub: string }
    ended.push(`${sub} ${new URL(url).searchParams.get('scope')}`)
    if (logoutFails) throw new TypeError('Failed to fetch')
  }
  if (url.includes('/logout')) return new Response(null, { status: 204 })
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
  // A busy machine takes longer than that to load the account, and a test that starts sooner signs in with nobody there.
  for (let waits = 0; auth!.loading && waits < 250; waits++) await later(20)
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
  refuseSession = false
  logoutFails = false
  await getSupabase().auth.initialize()
  await getSupabase().auth.signOut({ scope: 'local' }).catch(() => {})
  store.clear()
  seen.length = 0
  ended.length = 0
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

test('a code taken without its answer arriving is followed by another, which signs the person in with the password they typed', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  const code = mail.code('ann@example.com')!
  mail.next['POST verify'] = 'lost'
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', code), { status: 'error', message: COULD_NOT_REACH })
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', '000000'), { status: 'error', message: RESET_CODE_FAILED }, 'other digits are still wrong')
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', code), { status: 'ok', newCode: true })
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([app.auth.user?.email, app.auth.passwordPending, mail.find('ann@example.com')!.password], ['ann@example.com', false, 'secret-ann'])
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

const CHECK = 'POST rpc/is_my_email_code'
/** The check before a code is sent (#1136) says yes, so that what follows it is tested too (#1081). */
const checkSaysYes = () => void (mail.next[CHECK] = { status: 200, body: true })
/** Codes that reached Supabase Auth. */
const sentOff = () => asked('POST verify').map((body) => body.token)

/** All the phone keeps but the note about the code, which may change. */
const phone = () => Object.fromEntries([...store].filter(([key]) => key !== CODE))
/** A guest with wines and a change waiting to be sent, on the code screen, and a code that is not theirs. */
async function guestWithOtherCode() {
  const app = await openGuest()
  store.set(cellarCacheKey(GUEST.id), '[{"id":"wine-1"}]')
  store.set(cellarOutboxKey(GUEST.id), '[{"op":"delete","id":"wine-2"}]')
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  assert.equal(mail.otherAccount('other', 'gus@example.com', 'secret-other').status, 200)
  await later()
  mail.asked.length = 0
  seen.length = 0
  return { app, code: mail.code('gus@example.com')!, before: phone() }
}

for (const reachable of [true, false]) test(`an accepted code only ever saves the guest who is on this phone${reachable ? '' : ', also when the other session cannot be ended'}`, async () => {
  const { app, code, before } = await guestWithOtherCode()
  logoutFails = !reachable
  const announced: string[] = []
  const { data } = getSupabase().auth.onAuthStateChange((event, next) => void announced.push(`${event} ${next?.user.id}`))
  await later()
  announced.length = 0
  checkSaysYes()
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', code), { status: 'error', message: CODE_SAVED_NOTHING })
  await later()
  data.subscription.unsubscribe()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, app.auth.loading, app.auth.away, app.auth.endedNotice], [true, GUEST.id, false, null, null])
  assert.deepEqual([phone(), announced, names()], [before, [], []], 'the session, wines and queue as they were; nothing announced or counted')
  assert.deepEqual([asked('PUT user'), mail.find('other')!.password, mail.find(GUEST.id)!.password], [[], 'secret-other', 'secret-gus'])
  assert.deepEqual(ended, ['other local'])
  // Nothing leads back to that address, also after a restart.
  assert.equal(app.auth.emailCode, null)
  const again = (app.close(), await open())
  assert.deepEqual([again.auth.isGuest, again.auth.user?.id, again.auth.emailCode], [true, GUEST.id, null])
  mail.minute()
  assert.deepEqual(await again.auth.sendEmailCode('guest_save', 'gus@example.com'), { status: 'error', message: 'There is already an account with this email. Sign in instead.' })
  assert.equal((await again.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')).error, 'There is already an account with this email. Sign in instead.')
  // The way the message names works.
  assert.deepEqual(await again.auth.saveGuestWithEmail('gus@work.example', 'secret-gus'), { error: null, needsConfirmation: true })
  assert.deepEqual(await again.auth.verifyEmailCode('guest_save', 'gus@work.example', mail.code('gus@work.example')!), { status: 'ok' })
  await later()
  assert.deepEqual([again.auth.isGuest, again.auth.user?.id, again.auth.user?.email], [false, GUEST.id, 'gus@work.example'])
  again.close()
})

test('an accepted code that saved nobody here, its answer lost, leaves the guest as they were', async () => {
  const { app, code, before } = await guestWithOtherCode()
  checkSaysYes()
  mail.next['POST verify'] = 'lost'
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', code), { status: 'error', message: COULD_NOT_REACH })
  assert.deepEqual(phone(), before)
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', code), { status: 'error', message: RESET_CODE_FAILED })
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, names(), asked('PUT user')], [true, GUEST.id, [], []])
  app.close()
})

for (const own of ['first', 'last']) test(`a guest's code is checked against their own request first, then saves them with the password they typed (${own === 'first' ? 1 : 2} of 2)`, async () => {
  const app = await openGuest()
  const other = () => assert.equal(mail.otherAccount('other', 'gus@example.com', 'secret-other').status, 200)
  if (own === 'last') other()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  if (own === 'first') other()
  await later()
  const [theirs, another] = [GUEST.id, 'other'].map((id) => mail.find(id)!.code!.digits)
  const before = phone()
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', another!), { status: 'error', message: RESET_CODE_FAILED })
  await later()
  assert.deepEqual([sentOff(), phone(), app.auth.isGuest, app.auth.user?.id, app.auth.emailCode?.email], [[], before, true, GUEST.id, 'gus@example.com'])
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', theirs!), { status: 'ok' })
  await later()
  assert.deepEqual([sentOff(), app.auth.isGuest, app.auth.user?.id, app.auth.user?.email], [[theirs], false, GUEST.id, 'gus@example.com'])
  assert.deepEqual([mail.find('gus@example.com')!.user.id, mail.find('gus@example.com')!.password], [GUEST.id, 'secret-gus'])
  app.close()
})

test('without a clear yes the code is not sent, and the guest can try again', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const verify = () => app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!)
  const before = phone()
  const cases: [Mail['next'][string], string][] = [
    [null, COULD_NOT_REACH],
    ['lost', COULD_NOT_REACH],
    // What PostgREST says while the migration isn't applied.
    [{ status: 404, body: { code: 'PGRST202', details: 'Searched for the function public.is_my_email_code with parameter code, but no matches were found in the schema cache.', hint: null, message: 'Could not find the function public.is_my_email_code(code) in the schema cache' } }, GUEST_FAILED],
    [{ status: 500, body: { code: 'XX000', message: 'internal error' } }, GUEST_FAILED],
    [{ status: 401, body: { code: 'PGRST301', message: 'JWT expired' } }, GUEST_FAILED],
    [{ status: 200, body: null }, GUEST_FAILED],
    [{ status: 200, body: 'true' }, GUEST_FAILED],
  ]
  for (const [answer, message] of cases) {
    mail.next[CHECK] = answer
    assert.deepEqual(await verify(), { status: 'error', message })
  }
  // Never answered: given up like any other request.
  const { setTimeout: wait } = globalThis
  globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: []) => wait(run, ms === SAVE_WAIT_MS ? 50 : ms, ...rest)) as typeof setTimeout
  held = { path: '/rpc/is_my_email_code', until: new Promise(() => {}) }
  try {
    assert.deepEqual(await verify(), { status: 'error', message: COULD_NOT_REACH })
  } finally {
    globalThis.setTimeout = wait
    held = null
  }
  await later()
  assert.deepEqual([sentOff(), phone(), app.auth.isGuest, app.auth.emailCode?.email], [[], before, true, 'gus@example.com'])
  // A new code starts the tries again (the stand-in counted the ones above).
  mail.minute()
  await app.auth.sendEmailCode('guest_save', 'gus@example.com')
  assert.deepEqual(await verify(), { status: 'ok' })
  app.close()
})

test('a code taken without its answer arriving still saves the account when the next check fails first', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const code = mail.code('gus@example.com')!
  const verify = (digits: string) => app.auth.verifyEmailCode('guest_save', 'gus@example.com', digits)
  mail.next['POST verify'] = 'lost'
  assert.deepEqual(await verify(code), { status: 'error', message: COULD_NOT_REACH })
  mail.next[CHECK] = null
  assert.deepEqual(await verify('000000'), { status: 'error', message: COULD_NOT_REACH })
  assert.deepEqual(await verify('000000'), { status: 'error', message: RESET_CODE_FAILED })
  assert.deepEqual(await verify(code), { status: 'ok' })
  await later()
  assert.deepEqual([sentOff(), app.auth.isGuest, app.auth.user?.id], [[code], false, GUEST.id])
  app.close()
})

test('after five tries a code is refused, and a new one works', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const verify = (digits: string) => app.auth.verifyEmailCode('guest_save', 'gus@example.com', digits)
  for (const digits of [...Array(5).fill('000000'), mail.code('gus@example.com')!]) assert.deepEqual(await verify(digits), { status: 'error', message: RESET_CODE_FAILED })
  assert.deepEqual(sentOff(), [])
  mail.minute()
  await app.auth.sendEmailCode('guest_save', 'gus@example.com')
  assert.deepEqual(await verify(mail.code('gus@example.com')!), { status: 'ok' })
  app.close()
})

test('a guest who left while the code was being checked sends nothing', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  let answer = () => {}
  held = { path: '/rpc/is_my_email_code', until: new Promise<void>((resolve) => (answer = resolve)) }
  const entering = app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!)
  await later()
  await app.auth.signOut()
  answer()
  assert.deepEqual(await entering, { status: 'error', message: GUEST_FAILED })
  await later()
  assert.deepEqual([sentOff(), app.auth.user], [[], null])
  app.close()
})

test('sign-up and reset codes, and a guest saved with the setting off, never ask for the check', async () => {
  const app = await open()
  await app.auth.signUp('ann@example.com', 'secret-ann')
  assert.deepEqual(await app.auth.verifyEmailCode('signup', 'ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await app.auth.signOut()
  await app.auth.sendPasswordReset('ann@example.com')
  assert.deepEqual(await app.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  assert.deepEqual([asked('POST verify').map((body) => body.type), asked(CHECK)], [['email', 'recovery'], []])
  app.close()
  const guest = await openGuest({ on: false })
  // Not there, as before the migration.
  always(CHECK, { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } })
  assert.deepEqual(await guest.auth.saveGuestWithEmail('gus@example.com', 'secret-gus', 'Gus'), { error: null, needsConfirmation: false })
  await later()
  assert.deepEqual([guest.auth.isGuest, guest.auth.user?.id, asked(CHECK)], [false, GUEST.id, []])
  guest.close()
})

test('a guest who left before the answer came is not signed in again by it', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  let answer = () => {}
  held = { path: '/auth/v1/verify', until: new Promise<void>((resolve) => (answer = resolve)) }
  const entering = app.auth.verifyEmailCode('guest_save', 'gus@example.com', mail.code('gus@example.com')!)
  await later()
  await app.auth.signOut()
  seen.length = 0
  answer()
  assert.deepEqual(await entering, { status: 'error', message: GUEST_FAILED })
  await later()
  assert.deepEqual([app.auth.user, store.has(SESSION), names(), kept()], [null, false, [], null])
  app.close()
})

test('a try that ends first leaves the one still on its way its good answer', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const code = mail.code('gus@example.com')!
  let answer = () => {}
  held = { path: '/auth/v1/verify', until: new Promise<void>((resolve) => (answer = resolve)) }
  const first = app.auth.verifyEmailCode('guest_save', 'gus@example.com', code)
  await later()
  held = null
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', '000000'), { status: 'error', message: RESET_CODE_FAILED })
  answer()
  assert.deepEqual(await first, { status: 'ok' })
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, ended], [false, GUEST.id, []])
  app.close()
})

test('an accepted code whose session this phone could not store saves the account on the next try', async () => {
  const app = await openGuest()
  await app.auth.saveGuestWithEmail('gus@example.com', 'secret-gus')
  const code = mail.code('gus@example.com')!
  refuseSession = true
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', code), { status: 'error', message: GUEST_FAILED })
  await later()
  assert.deepEqual(await app.auth.verifyEmailCode('guest_save', 'gus@example.com', code), { status: 'ok' })
  await later()
  assert.deepEqual([app.auth.isGuest, app.auth.user?.id, storedUser().email, mail.find(GUEST.id)!.password], [false, GUEST.id, 'gus@example.com', 'secret-gus'])
  assert.deepEqual(names().filter((name) => name === 'email_code_verified').length, 1)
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
  assert.deepEqual(asked('PUT user').map(({ password }) => password), ['secret-two', 'secret-two'])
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
  assert.deepEqual([app.auth.user?.email, app.auth.loading, worksWith('ann@example.com', 'secret-one', 'secret-two')], ['ann@example.com', true, []])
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

const notes = () => JSON.parse(store.get(PENDING) ?? '{}') as Record<string, unknown>
/** Signed up twice, restarted, and the code accepted: the app has no typed password. */
async function acceptedAfterRestart() {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  assert.deepEqual(await enter(app), { status: 'ok' })
  return app
}
/** Neither password typed before the code opens the account. */
const refused = () => assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two'), [])
/** On a phone that knows nothing of it, "Forgot password?" gets its owner in, and only the password set there works. */
async function resetElsewhere() {
  store.clear()
  await getSupabase().auth.signOut({ scope: 'local' })
  const phone = await open()
  mail.minute()
  await phone.auth.sendPasswordReset('ann@example.com')
  assert.deepEqual(await phone.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
  await later()
  assert.deepEqual([phone.auth.user?.email, phone.auth.passwordRecovery, phone.auth.passwordPending], ['ann@example.com', true, false])
  assert.equal(await phone.auth.updatePassword('secret-new'), null)
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two', 'secret-new'), ['secret-new'])
  phone.close()
}

test("one person's password still to choose is not touched by another's on the same phone", async () => {
  const app = await acceptedAfterRestart()
  assert.equal(app.auth.passwordPending, true)
  await app.auth.signOut()
  await later()
  // A second person, who enters a wrong code and then the right one.
  mail.minute()
  await app.auth.signUp('cat@example.com', 'secret-cat')
  await enter(app, '000000', 'cat@example.com')
  assert.deepEqual(notes(), { 'ann@example.com': true }, "another's wrong code leaves it")
  assert.deepEqual(await enter(app, mail.code('cat@example.com'), 'cat@example.com'), { status: 'ok' })
  assert.deepEqual([app.auth.user?.email, notes()], ['cat@example.com', { 'ann@example.com': true }])
  // Deleting their account clears what is theirs only.
  await app.auth.signOut(undefined, true)
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': true })
  app.close()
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
  assert.deepEqual(notes(), { 'ann@example.com': true, 'cat@example.com': true })
  assert.equal(await again.auth.updatePassword('secret-cat-2'), null)
  await later()
  assert.deepEqual(notes(), { 'ann@example.com': true })
  again.close()
})

// Once a code is accepted the account has only a password set after it, whatever the phone does next.
const LEAVING: (() => Promise<unknown>)[] = [
  async () => {
    const app = await acceptedAfterRestart()
    await app.auth.signOut()
    app.close()
  },
  async () => {
    const app = await signedUpTwice()
    const back = always('PUT user', failed)
    await enter(app)
    assert.equal(app.auth.passwordPending, true)
    await app.auth.signOut()
    back()
    app.close()
  },
  async () => {
    const app = await acceptedAfterRestart()
    mail.next['PUT user'] = null
    assert.equal(await app.auth.updatePassword('secret-three'), COULD_NOT_REACH)
    await app.auth.signOut()
    app.close()
  },
  async () => {
    const app = await signedUpTwice()
    mail.next['POST verify'] = 'lost'
    assert.deepEqual(await enter(app), { status: 'error', message: COULD_NOT_REACH })
    app.close()
  },
  async () => {
    const app = await signedUpTwice()
    mail.next['POST verify'] = 'lost'
    await enter(app)
    await app.auth.sendPasswordReset('ann@example.com')
    assert.deepEqual(await app.auth.verifyResetCode('ann@example.com', mail.code('ann@example.com')!), { status: 'ok' })
    await later()
    assert.equal(app.auth.passwordPending, true)
    await app.auth.signOut()
    app.close()
  },
]
for (const [at, leave] of LEAVING.entries()) test(`after an accepted code only a password set since opens the account, and "Forgot password?" always does (${at + 1} of ${LEAVING.length})`, async () => {
  await leave()
  await later()
  refused()
  await resetElsewhere()
})

test('a password the person chose stays, whatever became of their other tries', async () => {
  const first = await signedUpTwice()
  first.close()
  const app = await open()
  const back = always('PUT user', failed)
  await enter(app)
  back()
  const writes = asked('PUT user').length
  mail.next['PUT user'] = 'lost'
  assert.equal(await app.auth.updatePassword('secret-three'), COULD_NOT_REACH)
  mail.next['PUT user'] = { status: 422, body: { code: 'weak_password', message: 'Password is known to be weak and easy to guess, please choose a different one.' } }
  assert.equal(typeof (await app.auth.updatePassword('secret-four')), 'string')
  for (const event of [() => page.dispatchEvent(new Event('visibilitychange')), () => window.dispatchEvent(new Event('online'))]) {
    event()
    await later()
  }
  app.close()
  const again = await open()
  await later()
  assert.equal(again.auth.passwordPending, true, 'still asked: the app never heard')
  assert.deepEqual(asked('PUT user').slice(writes).map(({ password }) => password), ['secret-three', 'secret-four'], 'the app writes only what the person typed')
  assert.deepEqual(worksWith('ann@example.com', 'secret-one', 'secret-two', 'secret-three'), ['secret-three'])
  assert.equal(await again.auth.updatePassword('secret-three'), null)
  again.close()
})

for (const expired of [false, true]) test(`a password saved just as the signal returns is the one that stays (${expired ? 'expired' : 'valid'} session)`, async () => {
  const app = await acceptedAfterRestart()
  app.close()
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
  online = true
  slow = 'PUT'
  assert.equal(await again.auth.updatePassword('secret-three'), null)
  window.dispatchEvent(new Event('online'))
  await later(700)
  assert.deepEqual(asked('PUT user').map(({ password }) => password), ['secret-three'], 'nothing else is written')
  assert.deepEqual([worksWith('ann@example.com', 'secret-three'), store.has(PENDING)], [['secret-three'], false])
  again.close()
  delete (navigator as { onLine?: boolean }).onLine
})

test("a note left by an earlier version of the app still asks for a password", async () => {
  const app = await acceptedAfterRestart()
  app.close()
  for (const old of ['sent', 'accepted', 'replaced']) {
    store.set(PENDING, JSON.stringify({ 'ann@example.com': old }))
    const again = await open()
    assert.equal(again.auth.passwordPending, true)
    again.close()
  }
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
  assert.deepEqual(notes(), { 'ann@example.com': true })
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
    store.set(PENDING, JSON.stringify({ 'ann@example.com': true }))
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
