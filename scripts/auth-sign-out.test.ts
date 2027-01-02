/**
 * The app's real AuthProvider and Supabase client over a fake server (#428):
 * signing out, then each way in. Most tests render to a string, so effects don't
 * run and state doesn't change; the functions it hands out are the real ones.
 * `mountAuth` runs the effects too, to see which account the app would open.
 *
 * Many tests wait out real seconds, one after another, so the file runs in three
 * parts at once (test-parts.ts). Keep the order: some tests rely on the ones
 * before them to clear up a failed renewal.
 */
import assert from 'node:assert/strict'
import { after, beforeEach, type TestContext } from 'node:test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'
import { createSavedSession } from '../src/lib/savedSession.ts'
import { COULD_NOT_REACH, GUEST_FAILED } from '../src/lib/supabaseConfig.ts'
import type { useAuth } from '../src/context/AuthContext.tsx'
import { testParts } from './test-parts.ts'

const { test, startPart } = testParts('auth-sign-out')

const KEY = 'sb-fakeproj-auth-token'
const APP_ONLY = { status: 'error', message: 'Google and Apple sign-in work in the Decanti app.' }
const jwt = (exp: number, who: string, signIn: string) => ['{"alg":"HS256"}', JSON.stringify({ exp, sub: who, session_id: signIn, jti: sessionsGiven }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
let sessionsGiven = 0
/**
 * Each has its own refresh token: Supabase never gives one out twice, and the app relies on that. Each is a sign-in
 * of its own too, unless `signIn` names the one it renews.
 */
const session = (expiresIn: number, who: string, signIn = `${who}-sign-in-${sessionsGiven + 1}`) => {
  const expires_at = Math.floor(Date.now() / 1000) + expiresIn
  const refresh_token = `${who}-token-${++sessionsGiven}`
  return { access_token: jwt(expires_at, who, signIn), refresh_token, token_type: 'bearer', expires_in: 3600, expires_at, user: { id: who, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }
}

const store = new Map<string, string>()
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, {
  localStorage, document: page, BroadcastChannel: undefined,
  window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page, HTMLIFrameElement: class {} }),
})

type Answer = () => Response | Promise<Response>
const NO_ANSWER: Answer = () => { throw new TypeError('Load failed') }
const settings: Answer = () => Response.json({})
let answers: Record<string, Answer> = {}
let sent: string[] = []
/** The same requests by what they do: 'token refresh_token' renews a session, 'token password' signs in. */
let asked: string[] = []
globalThis.fetch = async (input) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  // Account data keeps its whole path.
  const name = url.pathname.replace('/auth/v1/', '')
  sent.push(name)
  const grant = url.searchParams.get('grant_type')
  asked.push(grant ? `${name} ${grant}` : name)
  if (grant && answers[`${name} ${grant}`]) return answers[`${name} ${grant}`]()
  return (answers[name] ?? NO_ANSWER)()
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const context = (await vite.ssrLoadModule('/src/context/AuthContext.tsx')) as typeof import('../src/context/AuthContext.tsx')
const { setFeedbackListener } = (await vite.ssrLoadModule('/src/lib/feedback.ts')) as typeof import('../src/lib/feedback.ts')
const { getSupabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase.ts')

function openAuth() {
  let auth: ReturnType<typeof useAuth> | null = null
  const Probe = () => ((auth = context.useAuth()), null)
  renderToString(createElement(context.AuthProvider, null, createElement(Probe)))
  return auth!
}
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const { createRoot } = await import('react-dom/client')
/** The provider mounted for real. It draws nothing, so a bare event target stands in for the page. */
function mountAuth() {
  let auth: ReturnType<typeof useAuth> | null = null
  /** The user on each render: who the app had open. */
  const open: (string | null)[] = []
  const Probe = () => {
    auth = context.useAuth()
    open.push(auth.user?.id ?? null)
    return null
  }
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }) as never)
  root.render(createElement(context.AuthProvider, null, createElement(Probe)))
  return { auth: () => auth!, open, unmount: () => root.unmount() }
}
/** An answer held back until `send`. */
function held() {
  let send = (_: Response) => {}
  const reply = new Promise<Response>((resolve) => { send = resolve })
  return { answer: () => reply, send: (response: Response) => send(response) }
}

beforeEach(async () => {
  answers = {}
  await getSupabase().auth.initialize()
  store.clear()
  sent = []
  asked = []
})

test('Try it first checks the connection and the saved account before a sign-up (#428)', async () => {
  const auth = openAuth()
  assert.deepEqual(await auth.continueAsGuest(), { status: 'offline' })
  assert.deepEqual(sent, ['settings'])
  // Saved and still good: put back, never replaced.
  store.set(KEY, JSON.stringify(session(3600, 'kept')))
  answers = { settings }
  for (const provider of [null, 'apple', 'google'] as const) {
    // Afresh each time: once the account is open, a way in means saving it.
    const welcome = openAuth()
    assert.deepEqual(await (provider ? welcome.signInWithOAuth(provider) : welcome.continueAsGuest()), { status: 'ok' })
  }
  assert.deepEqual([sent.includes('signup'), store.has(KEY)], [false, true])
})

test("a sign-up that gets no answer says it didn't work, not that there is no connection (#428)", async () => {
  answers = { settings }
  assert.deepEqual(await openAuth().continueAsGuest(), { status: 'error', message: GUEST_FAILED })
})

test('an odd answer to the check never locks the ways in; a refused key is named and checked again too (#428)', async () => {
  const auth = openAuth()
  for (const odd of [() => new Response('<html>', { status: 403 }), () => new Response('<html>', { status: 404 })]) {
    answers = { settings: odd }
    assert.deepEqual(await auth.continueAsGuest(), { status: 'offline' })
  }
  answers = { settings: () => Response.json({ message: 'Invalid API key' }, { status: 401 }) }
  const refused = await auth.continueAsGuest()
  assert.match(refused.status === 'error' ? refused.message : '', /Invalid Supabase API key/)
  answers = { settings, signup: () => Response.json(session(3600, 'guest')) }
  assert.deepEqual(await auth.continueAsGuest(), { status: 'ok' })
})

test('signing out sticks whatever the server says, and each way in then starts afresh (#428)', async () => {
  const failures: Record<string, Answer> = {
    offline: NO_ANSWER,
    'no reply at all': () => new Promise(() => {}),
    429: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
    503: () => new Response('{}', { status: 503 }),
    'a proxy page': () => new Response('<html>', { status: 403 }),
  }
  for (const [name, failure] of Object.entries(failures)) {
    for (const [age, expiresIn] of [['expired', -3600], ['valid', 3600]] as const) {
      const auth = openAuth()
      store.set(KEY, JSON.stringify(session(expiresIn, `old-${name}-${age}`)))
      answers = { settings: failure, token: failure, logout: failure }
      const start = Date.now()
      await auth.signOut()
      assert.ok(Date.now() - start < 1000, `${name}, ${age}: prompt`)
      assert.equal(store.has(KEY), false, `${name}, ${age}: gone`)

      answers = { settings, token: () => Response.json(session(3600, 'old')), signup: () => Response.json(guestSession(3600, 'new-guest')) }
      assert.deepEqual(await auth.signInWithOAuth('apple'), APP_ONLY, 'Apple starts its own flow')
      assert.deepEqual(await auth.signInWithOAuth('google'), APP_ONLY, 'so does Google')
      assert.equal(store.has(KEY), false)
      assert.deepEqual(await auth.continueAsGuest(), { status: 'ok' })
      assert.equal(JSON.parse(store.get(KEY)!).user.id, 'new-guest', `${name}, ${age}`)
      await later(20)
      assert.equal(JSON.parse(store.get(KEY)!).user.id, 'new-guest', 'the sign-out before it leaves the new account alone')
      store.clear()
    }
  }
})

test("after a deletion, a saved session that can't be removed still doesn't keep the account open (#662)", async (t) => {
  answers = { settings, token: () => Response.json(session(3600, 'deleted')), logout: () => new Response(null, { status: 204 }) }
  store.set(KEY, JSON.stringify(session(3600, 'deleted')))
  const app = mountAuth()
  await later(50)
  assert.equal(app.auth().user?.id, 'deleted')
  t.mock.method(localStorage, 'removeItem', () => { throw new Error('storage failed') })
  t.mock.method(console, 'error', () => {})
  // An ordinary sign-out still reports it, and stays.
  await assert.rejects(app.auth().signOut(), /storage failed/)
  await app.auth().signOut(undefined, true)
  await later(20)
  assert.deepEqual([app.auth().user, app.auth().session], [null, null])
  app.unmount()
})

test('a refresh already on its way cannot bring the account back (#428)', async () => {
  let answer = (_: Response) => {}
  answers = { token: () => new Promise((resolve) => { answer = resolve }), logout: () => new Response(null, { status: 204 }) }
  store.set(KEY, JSON.stringify(session(-3600, 'leaving')))
  const seen: string[] = []
  const { data } = getSupabase().auth.onAuthStateChange((event, next) => { if (next) seen.push(event) })
  const refreshing = getSupabase().auth.getSession()
  await later(20)
  assert.deepEqual(sent, ['token'])
  const auth = openAuth()
  const answerOld = answer
  store.set('decanti.friend-request-addresses.v1', '{"userId":"old","addresses":{"f1":"sam@example.com"}}')
  await auth.signOut()
  assert.equal(store.has('decanti.friend-request-addresses.v1'), false, 'addresses typed for friend requests go too (#593)')
  answerOld(Response.json(session(3600, 'renewed')))
  assert.equal((await refreshing).data.session, null)
  await later(20)
  assert.deepEqual([store.has(KEY), seen], [false, []])
  data.subscription.unsubscribe()
})

test('a signed-out refresh token is never sent, and a reply already on its way is refused (#428)', async () => {
  const saved = createSavedSession(() => localStorage, KEY)
  const reply = held()
  let calls = 0
  // Only the first request is held back, so one that shouldn't be sent fails the test instead of hanging it.
  const keeping = saved.keepingFetch(async () => (calls++ === 0 ? reply.answer() : Response.json(session(3600, 'renewed'))))
  const leaving = session(-3600, 'leaving')
  const refresh = () => keeping('https://fakeproj.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: leaving.refresh_token }) })
  const refused = async (response: Response) => assert.deepEqual([response.status, (await response.json()).code], [400, 'refresh_token_not_found'])

  const onItsWay = refresh()
  store.set(KEY, JSON.stringify(leaving))
  const quiet = { initialize: async () => {}, signOut: async () => ({ error: null }) }
  const server = { refreshSession: async () => ({ data: { session: null } }), admin: { signOut: async () => {} } }
  await saved.end(quiet as never, () => server as never)

  // Asked for after the sign-out: refused here, so the server can't renew it.
  await refused(await refresh())
  assert.equal(calls, 1)
  // Sent before it: the renewed session in the reply never reaches auth-js.
  reply.send(Response.json(session(3600, 'renewed')))
  await refused(await onItsWay)
})

test('signing out while the app is still loading does not open the account afterwards (#428)', async () => {
  const reply = held()
  answers = { settings, token: reply.answer, logout: () => new Response(null, { status: 204 }) }
  store.set(KEY, JSON.stringify(session(3600, 'loading')))
  const app = mountAuth()
  await later(50)
  assert.deepEqual(sent.filter((name) => name === 'token'), ['token'], 'the launch refresh is on its way')
  await app.auth().signOut()
  const from = app.open.length
  reply.send(Response.json(session(3600, 'loading')))
  await later(50)
  assert.deepEqual([...new Set(app.open.slice(from))].filter(Boolean), [])
  assert.equal(app.auth().session, null)
  app.unmount()
})

test('an account update that answers after sign-out does not open the account again (#428)', async () => {
  const reply = held()
  answers = { settings, token: () => Response.json(session(3600, 'updating')), user: reply.answer, logout: () => new Response(null, { status: 204 }) }
  store.set(KEY, JSON.stringify(session(3600, 'updating')))
  const app = mountAuth()
  await later(50)
  assert.equal(app.auth().user?.id, 'updating')
  const updating = app.auth().updatePassword('new-password')
  await later(20)
  assert.ok(sent.includes('user'), 'the update is on its way')
  await app.auth().signOut()
  await later(20)
  const from = app.open.length
  reply.send(Response.json(session(3600, 'updating').user))
  assert.equal(await updating, null)
  await later(50)
  assert.deepEqual([...new Set(app.open.slice(from))].filter(Boolean), [])
  assert.equal(app.auth().session, null)
  app.unmount()
})

test('online, signing out still ends the account on the server, renewing an expired token first (#428)', async () => {
  answers = { token: () => Response.json(session(3600, 'renewed')), logout: () => new Response(null, { status: 204 }) }
  store.set(KEY, JSON.stringify(session(3600, 'valid')))
  await openAuth().signOut()
  await later(20)
  assert.deepEqual(sent, ['logout'])
  sent = []
  store.set(KEY, JSON.stringify(session(-3600, 'expired')))
  await openAuth().signOut()
  await later(20)
  assert.deepEqual([sent, store.has(KEY)], [['token', 'logout'], false])
})

test('the app keeps a session through a refusal that is not about it (#428)', async () => {
  answers = { token: () => Response.json({ message: 'blocked by network policy' }, { status: 403 }) }
  store.set(KEY, JSON.stringify(session(-3600, 'staying')))
  const refreshing = getSupabase().auth.getSession()
  await later(50)
  assert.deepEqual([sent, store.has(KEY)], [['token'], true])
  // Only the server's own word ends it, which also stops the retries.
  answers = { token: () => Response.json({ code: 'refresh_token_not_found' }, { status: 400 }) }
  await refreshing
  assert.equal(store.has(KEY), false)
})

test('a sign-out still finishing leaves the next account alone, on the phone and on the server (#428)', async () => {
  const saved = createSavedSession(() => localStorage, KEY)
  store.set(KEY, JSON.stringify(session(-3600, 'leaving')))
  const calls: string[] = []
  let ready = () => {}
  const wait = new Promise<void>((resolve) => { ready = resolve })
  const auth = { initialize: () => wait, signOut: async () => calls.push('local sign-out') }
  const server = { refreshSession: async () => (await wait, { data: { session: session(3600, 'renewed') } }), admin: { signOut: async (_: string, scope: string) => calls.push(`server ${scope}`) } }
  await saved.end(auth as never, () => server as never)
  assert.equal(await saved.exists(), false)
  store.set(KEY, JSON.stringify(session(3600, 'next')))
  ready()
  await later(20)
  assert.deepEqual([await saved.exists(), calls], [true, ['server local']])
})

/** The server's answer to a request with a token of a session that has ended. */
const sessionGone = () => Response.json({ code: 403, error_code: 'session_not_found', msg: 'Session not found' }, { status: 403 })

/** A phone's storage: Preferences answers calls one at a time, in order. */
function phoneStorage(saved: object) {
  const disk = new Map([[KEY, JSON.stringify(saved)]])
  let queue = Promise.resolve()
  const call = <T>(run: () => T) => {
    const done = queue.then(() => later(1)).then(run)
    queue = done.then(() => {})
    return done
  }
  return { disk, storage: { getItem: (k: string) => call(() => disk.get(k) ?? null), setItem: (k: string, v: string) => call(() => void disk.set(k, v)), removeItem: (k: string) => call(() => void disk.delete(k)) } }
}

test('on a phone, where storage takes a moment, a refresh being saved during the sign-out is undone (#428)', async () => {
  // A logout that is never answered must not leave the session on the phone until it gives up.
  const logouts = { answered: () => new Response(null, { status: 204 }), unanswered: () => new Promise<Response>(() => {}) }
  for (const [logout, answer] of Object.entries(logouts)) for (let delay = 0; delay < 14; delay++) {
    const { disk, storage } = phoneStorage(session(-3600, 'leaving'))
    const saved = createSavedSession(() => storage, KEY)
    const server = async (input: RequestInfo | URL) => (String(input).includes('/token') ? Response.json(session(3600, 'renewed')) : answer())
    const make = (keep: boolean) => createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: keep ? KEY : `${KEY}-spare`, autoRefreshToken: false, detectSessionInUrl: false, persistSession: keep, ...(keep ? { storage } : {}) }, global: { fetch: keep ? saved.keepingFetch(server) : server } }).auth
    const auth = make(true)
    let open: string | null = null
    auth.onAuthStateChange((_, next) => { if (!saved.wasEnded(next)) open = next?.user.id ?? null })
    await auth.initialize()
    void auth.getSession()
    await later(delay)
    await saved.end(auth, () => make(false))
    await later(60)
    assert.deepEqual([disk.has(KEY), open], [false, null], `signed out ${delay}ms into the refresh, logout ${logout}`)
  }
})

test("another account's sign-in stays, whenever a renewal or change of the one before it ends (#1161)", async () => {
  const sent = { renewal: (auth: SupabaseClient['auth']) => auth.getSession(), change: (auth: SupabaseClient['auth']) => auth.updateUser({ data: { a: 1 } }) }
  for (const [kind, send] of Object.entries(sent)) for (let delay = 0; delay < 21; delay++) {
    const { disk, storage } = phoneStorage(session(kind === 'renewal' ? -3600 : 3600, 'before'))
    const saved = createSavedSession(() => storage, KEY)
    const old = held()
    const server = async (input: RequestInfo | URL) => (String(input).includes('/verify') ? Response.json(session(3600, 'next')) : old.answer())
    const auth = createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false, storage: saved.keepingStorage(storage) }, global: { fetch: saved.keepingFetch(server) } }).auth
    let open: string | undefined
    auth.onAuthStateChange((_, next) => { if (next && !saved.isReplaced(next)) open = next.user.id })
    // As the app does when it starts.
    await saved.account()
    void send(auth)
    await later(20)
    // The sign-in lands before, during and after the old one's save.
    setTimeout(() => old.send(Response.json(kind === 'renewal' ? session(3600, 'before') : session(3600, 'before').user)), 7)
    await later(delay)
    assert.equal((await auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })).error, null)
    await later(40)
    assert.deepEqual([JSON.parse(disk.get(KEY)!).user.id, open], ['next', 'next'], `signed in ${delay - 7}ms after the answer to the ${kind}`)
  }
})

/** auth-js on a phone, as the app sets it up. */
function phoneAuth(before: object, server: (path: string) => Response | Promise<Response>) {
  const { disk, storage } = phoneStorage(before)
  const phone = {
    ...storage,
    full: false,
    setItem: async (k: string, v: string) => {
      if (phone.full) throw new Error('full')
      await storage.setItem(k, v)
    },
  }
  const saved = createSavedSession(() => phone, KEY)
  const fetch = async (input: RequestInfo | URL) => server(new URL(String(input)).pathname.replace('/auth/v1/', ''))
  const { auth } = createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false, storage: saved.keepingStorage(phone) }, global: { fetch: saved.keepingFetch(fetch) } })
  return { auth, saved, phone, onPhone: () => (disk.has(KEY) ? (JSON.parse(disk.get(KEY)!) as ReturnType<typeof session>) : null) }
}

test('the end of an older login, heard late, leaves the new one on the phone (#1161)', async () => {
  const ends = {
    lookup: { lasts: 3600, send: (auth: SupabaseClient['auth']) => auth.getUser(), answer: sessionGone },
    renewal: { lasts: -3600, send: (auth: SupabaseClient['auth']) => auth.getSession(), answer: () => Response.json({ code: 'refresh_token_not_found' }, { status: 400 }) },
  }
  for (const [kind, { lasts, send, answer }] of Object.entries(ends)) for (let delay = 0; delay < 21; delay++) {
    const old = held()
    const { auth, saved, onPhone } = phoneAuth(session(lasts, 'before'), (path) => (path === 'verify' ? Response.json(session(3600, 'next')) : old.answer()))
    await saved.account()
    void send(auth)
    await later(20)
    setTimeout(() => old.send(answer()), 7)
    await later(delay)
    assert.equal((await auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })).error, null)
    await later(40)
    assert.equal(onPhone()?.user.id, 'next', `signed in ${delay - 7}ms after the answer to the ${kind}`)
  }
})

test('the saved login still goes when it is the one that ended, or is signed out (#1161)', async () => {
  const ways: Record<string, (auth: SupabaseClient['auth']) => Promise<unknown>> = {
    'the server calls it dead': (auth) => auth.getUser(),
    'the server calls it dead once it was renewed': async (auth) => (await auth.refreshSession(), auth.getUser()),
    'auth-js signs out': (auth) => auth.signOut({ scope: 'local' }),
  }
  for (const [way, end] of Object.entries(ways)) {
    const { auth, onPhone } = phoneAuth(session(3600, 'before'), (path) => (path === 'verify' ? Response.json(session(3600, 'next')) : path === 'token' ? Response.json(session(3600, 'next')) : path === 'logout' ? new Response(null, { status: 204 }) : sessionGone()))
    await auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
    assert.equal(onPhone()?.user.id, 'next')
    await end(auth)
    assert.equal(onPhone(), null, way)
  }
})

test("when another account's login can't be written, the one before it goes on (#1161)", async () => {
  // The old account's renewal ends after the failed write, or during it.
  for (const during of [false, true]) {
    const old = held()
    const { auth, saved, phone, onPhone } = phoneAuth(session(3600, 'before'), (path) => (path === 'verify' ? Response.json(session(3600, 'next')) : old.answer()))
    await saved.account()
    const renewed = session(3600, 'before')
    const renewal = during ? auth.refreshSession() : null
    await later(20)
    phone.full = true
    const write = phone.setItem
    // Full for the new login only.
    phone.setItem = async (k, v) => {
      if (during) old.send(Response.json(renewed))
      await later(during ? 15 : 0)
      await write(k, v).finally(() => { phone.full = false })
    }
    await assert.rejects(auth.verifyOtp({ token_hash: 'abc', type: 'recovery' }), /full/)
    old.send(Response.json(renewed))
    const { data } = await (renewal ?? auth.refreshSession())
    assert.deepEqual([onPhone()?.refresh_token, saved.isReplaced(data.session)], [renewed.refresh_token, false], during ? 'renewed during the write' : 'renewed after it')
  }
})

test('a guest whose saved account could not be written stays open as a guest (#1161)', async () => {
  const guest = (lasts: number) => ({ ...session(lasts, 'guest'), user: { ...session(lasts, 'guest').user, is_anonymous: true } })
  const renewed = guest(3600)
  const { auth, phone, onPhone } = phoneAuth(guest(3600), (path) => Response.json(path === 'verify' ? session(3600, 'guest') : renewed))
  phone.full = true
  await assert.rejects(auth.verifyOtp({ token_hash: 'abc', type: 'recovery' }), /full/)
  phone.full = false
  await auth.refreshSession()
  assert.equal(onPhone()?.refresh_token, renewed.refresh_token)
})

test('the end of an earlier sign-in to the same account leaves the new one, and of the same sign-in removes its renewal (#1161)', async () => {
  for (const renewed of [false, true]) {
    const old = held()
    const next = session(3600, 'someone', renewed ? 'first' : 'second')
    const { auth, onPhone } = phoneAuth(session(3600, 'someone', 'first'), (path) => (path === 'user' ? old.answer() : Response.json(next)))
    const asking = auth.getUser()
    await later(20)
    await (renewed ? auth.refreshSession() : auth.verifyOtp({ token_hash: 'abc', type: 'recovery' }))
    old.send(sessionGone())
    await asking
    await later(20)
    assert.equal(onPhone()?.refresh_token, renewed ? undefined : next.refresh_token, renewed ? 'renewed' : 'signed in again')
  }
})

test('a signed-out login that could not be removed goes when auth-js gives it up (#1161)', async () => {
  const { auth, saved, phone, onPhone } = phoneAuth(session(-3600, 'leaving'), () => assert.fail('sent'))
  const remove = phone.removeItem
  phone.removeItem = async () => { throw new Error('storage failed') }
  const quiet = { initialize: () => new Promise(() => {}), signOut: async () => ({ error: null }) }
  const server = { refreshSession: async () => ({ data: { session: null } }), admin: { signOut: async () => {} } }
  await assert.rejects(saved.end(quiet as never, () => server as never), /storage failed/)
  phone.removeItem = remove
  await auth.getSession()
  assert.equal(onPhone(), null)
})

test('an answer that comes after signing out saves nothing, and signing in to the same account again does (#1161)', async () => {
  const old = held()
  const first = session(3600, 'someone')
  const again = session(3600, 'someone')
  const { auth, saved, onPhone } = phoneAuth(first, (path) => (path === 'user' ? old.answer() : path === 'verify' ? Response.json(again) : new Response(null, { status: 204 })))
  const changing = auth.updateUser({ data: { a: 1 } })
  await later(20)
  const quiet = { initialize: () => new Promise(() => {}), signOut: async () => ({ error: null }) }
  const server = { refreshSession: async () => ({ data: { session: null } }), admin: { signOut: async () => {} } }
  await saved.end(quiet as never, () => server as never)
  old.send(Response.json(first.user))
  await changing
  await later(20)
  assert.equal(onPhone(), null)
  await auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
  assert.equal(onPhone()?.refresh_token, again.refresh_token)
})

test("an account's login saved since the app opened stays replaced by the next account's (#1161)", async () => {
  const old = held()
  const logins = [session(3600, 'before'), session(3600, 'next')]
  const { auth, onPhone } = phoneAuth(session(3600, 'earlier'), (path) => (path === 'user' ? old.answer() : Response.json(logins.shift())))
  const signIn = () => auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
  const before = logins[0]
  await signIn()
  const changing = auth.updateUser({ data: { a: 1 } })
  await later(20)
  await signIn()
  old.send(Response.json(before.user))
  await changing
  assert.equal(onPhone()?.user.id, 'next')
})

test('a storage call that never answers holds up no later sign-in or removal, and a read answered late undoes none (#1161)', async () => {
  // Each is a call that gets no answer. A read is answered in the end, by `land`, with what it had read.
  const stuck = async (call: 'setItem' | 'removeItem' | 'getItem', then: 'sign in' | 'sign out') => {
    const logins = [session(3600, 'before'), session(3600, 'next')]
    let land = () => {}
    let arm = () => {}
    const { auth, saved, phone, onPhone } = phoneAuth(session(3600, 'earlier'), (path) => {
      if (path !== 'logout') return Response.json(logins.shift())
      arm()
      return new Response(null, { status: 204 })
    })
    await auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
    const real = phone[call] as (...args: string[]) => Promise<unknown>
    const hold = () => {
      arm = () => {}
      Object.assign(phone, { [call]: (...args: string[]) => {
        if (args[0] !== KEY) return real(...args)
        Object.assign(phone, { [call]: real })
        const read = call === 'getItem' ? real(...args) : null
        return new Promise((resolve) => { land = () => resolve(read ?? real(...args)) })
      } })
    }
    // The stuck one: a save of the login that is there, or, once a sign-out is answered, its removal or the read before that.
    if (call === 'setItem') hold()
    else arm = hold
    const first = call === 'setItem' ? saved.keepingStorage(phone).setItem(KEY, JSON.stringify(onPhone())) : auth.signOut({ scope: 'local' })
    await later(20)
    const next = then === 'sign in' ? auth.verifyOtp({ token_hash: 'abc', type: 'recovery' }) : auth.signOut({ scope: 'local' })
    const done = await Promise.race([next.then(() => true), later(8000).then(() => false)])
    assert.ok(done, `${call} stuck, ${then}`)
    const left = then === 'sign in' ? 'next' : undefined
    assert.equal(onPhone()?.user.id, left, `${call} stuck, ${then}`)
    if (call !== 'getItem') return
    land()
    await first
    await later(20)
    assert.equal(onPhone()?.user.id, left, `${call} answered after ${then}`)
  }
  await Promise.all((['setItem', 'removeItem', 'getItem'] as const).flatMap((call) => (['sign in', 'sign out'] as const).map((then) => stuck(call, then))))
})

test("a sign-in reported as failed isn't left saved (#1161)", async () => {
  const { disk, storage } = phoneStorage(session(3600, 'earlier'))
  let writes = 0
  const phone = createSavedSession(() => storage, KEY).keepingStorage({ ...storage, setItem: async (k: string, v: string) => {
    const write = ++writes
    // The first is answered late, after the second has had its turn and failed.
    if (write === 1) await later(5500)
    if (write === 2) {
      await later(1000)
      throw new Error('full')
    }
    await storage.setItem(k, v)
  } })
  const first = phone.setItem(KEY, JSON.stringify(session(3600, 'before')))
  await assert.rejects(async () => phone.setItem(KEY, JSON.stringify(session(3600, 'next'))), /full/)
  await first
  await later(20)
  assert.equal(JSON.parse(disk.get(KEY)!).user.id, 'before')
})

test("a login whose save gets no answer is still replaced by the next account's (#1161)", async () => {
  const { disk, storage } = phoneStorage(session(3600, 'earlier'))
  let writes = 0
  const phone = createSavedSession(() => storage, KEY).keepingStorage({ ...storage, setItem: (k: string, v: string) => (++writes === 1 ? new Promise<void>(() => {}) : storage.setItem(k, v)) })
  const before = JSON.stringify(session(3600, 'before'))
  void phone.setItem(KEY, before)
  await phone.setItem(KEY, JSON.stringify(session(3600, 'next')))
  // As auth-js saves it again after a change to that account, sent before.
  await phone.setItem(KEY, before)
  assert.equal(JSON.parse(disk.get(KEY)!).user.id, 'next')
})

test("the new password screen stays when the older login's end is heard late (#1161)", async () => {
  const old = held()
  answers = { settings, token: () => Response.json(session(3600, 'before')), user: old.answer, verify: () => Response.json(session(3600, 'next')) }
  store.set(KEY, JSON.stringify(session(3600, 'before')))
  const app = mountAuth()
  await later(50)
  const asking = getSupabase().auth.getUser()
  await later(20)
  await getSupabase().auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
  await later(20)
  old.send(sessionGone())
  await asking
  await later(20)
  const { session: open, passwordRecovery, accountEnded } = app.auth()
  app.unmount()
  assert.deepEqual([open?.user.id, passwordRecovery, accountEnded], ['next', true, false])
})

test("a change of the account before, answered after another's sign-in, does not open it again (#1161)", async () => {
  const old = held()
  const before = session(3600, 'before')
  answers = { settings, token: () => Response.json(before), user: old.answer, verify: () => Response.json(session(3600, 'next')) }
  store.set(KEY, JSON.stringify(before))
  const app = mountAuth()
  await later(50)
  const changing = getSupabase().auth.updateUser({ data: { a: 1 } })
  await later(20)
  await getSupabase().auth.verifyOtp({ token_hash: 'abc', type: 'recovery' })
  await later(20)
  old.send(Response.json(before.user))
  await changing
  await later(20)
  const open = app.auth().user?.id
  app.unmount()
  assert.deepEqual([open, savedId()], ['next', 'next'])
})

// Email on the welcome screen (#452).

const GUEST_STAYS = 'Your guest wines are still here. To use another account, go to More, then Save your account.'
const ACCOUNT_STAYS = "You're still signed in. To use another account, sign out first."
const DEAD: Answer = () => Response.json({ code: 'refresh_token_not_found' }, { status: 400 })
const guestSession = (expiresIn: number, who: string) => {
  const guest = session(expiresIn, who)
  return { ...guest, user: { ...guest.user, is_anonymous: true } }
}
const savedId = () => (store.has(KEY) ? JSON.parse(store.get(KEY)!).user.id : null)
/** The four email requests, and what each sends. */
const EMAIL = {
  'token password': (auth: ReturnType<typeof useAuth>) => auth.signIn('b@example.com', 'secret-b'),
  signup: (auth: ReturnType<typeof useAuth>) => auth.signUp('b@example.com', 'secret-b', 'Bea'),
  recover: (auth: ReturnType<typeof useAuth>) => auth.sendPasswordReset('b@example.com'),
  verify: (auth: ReturnType<typeof useAuth>) => auth.verifyResetCode('b@example.com', '123456'),
}
const emailSent = () => asked.filter((name) => name in EMAIL)

/** Collects toasts, and answers each question with `answer`. */
function feedback(answer: () => boolean | Promise<boolean> = () => assert.fail('asked something')) {
  const toasts: string[] = []
  const questions: { title: string; message?: string; focusCancel: boolean }[] = []
  /** How long each toast stays, when not the usual 4.5 seconds. */
  const stays: (number | undefined)[] = []
  const dismissed = { times: 0 }
  setFeedbackListener({
    dismiss: () => void dismissed.times++,
    toast: ({ message, ms }) => {
      toasts.push(message)
      stays.push(ms)
    },
    confirm: ({ title, message, focusCancel, resolve }) => {
      questions.push({ title, message, focusCancel })
      void Promise.resolve(answer()).then(resolve)
    },
  })
  return { toasts, questions, stays, dismissed }
}

test('an email form opens the saved account instead of replacing it, and says so once (#452)', async () => {
  for (const [name, send] of Object.entries(EMAIL)) for (const guest of [true, false]) {
    const { toasts, stays } = feedback()
    store.clear()
    const app = mountAuth()
    await later(30)
    const who = `kept-${name}-${guest}`
    store.set(KEY, JSON.stringify((guest ? guestSession : session)(-3600, who)))
    answers = { settings, 'token refresh_token': () => Response.json((guest ? guestSession : session)(3600, who)) }
    asked = []
    const result = await send(app.auth())
    await later(30)
    assert.deepEqual([emailSent(), savedId()], [[], who], name)
    assert.equal(result.status, 'ok')
    assert.equal(app.auth().user?.id, who)
    assert.deepEqual(toasts, [guest ? GUEST_STAYS : ACCOUNT_STAYS])
    assert.ok(stays[0]! >= 10_000, 'long enough to read')
    app.unmount()
  }
  setFeedbackListener(null)
})

test('the saved account coming back by itself while an email form waits says so too (#452)', async () => {
  const { toasts } = feedback()
  const app = mountAuth()
  await later(30)
  store.set(KEY, JSON.stringify(guestSession(-3600, 'back-by-itself')))
  const check = held()
  answers = { settings: check.answer, 'token refresh_token': () => Response.json(guestSession(3600, 'back-by-itself')) }
  asked = []
  const waiting = app.auth().signIn('b@example.com', 'secret-b')
  await later(20)
  await getSupabase().auth.getSession()
  await later(30)
  assert.equal(app.auth().user?.id, 'back-by-itself')
  check.send(Response.json({}))
  await waiting
  await later(30)
  assert.deepEqual([emailSent(), app.auth().user?.id, toasts], [[], 'back-by-itself', [GUEST_STAYS]])
  app.unmount()
  setFeedbackListener(null)
})

test('with the saved account out of reach, ten submits of each email form send nothing and keep it (#452)', async () => {
  const failures: Record<string, Answer> = {
    offline: NO_ANSWER,
    429: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
    503: () => new Response('{}', { status: 503 }),
    'a proxy page': () => new Response('<html>', { status: 403 }),
  }
  for (const [name, failure] of Object.entries(failures)) for (const send of Object.values(EMAIL)) {
    store.set(KEY, JSON.stringify(guestSession(-3600, 'out-of-reach')))
    const before = store.get(KEY)
    answers = { settings: failure, token: failure, signup: failure, recover: failure, verify: failure }
    const auth = openAuth()
    const results = await Promise.all(Array.from({ length: 10 }, () => send(auth)))
    assert.deepEqual([emailSent(), store.get(KEY)], [[], before], name)
    for (const result of results) assert.deepEqual([result.status, 'canLeave' in result && result.canLeave], ['reconnecting', false], name)
  }
})

test('with nothing saved, a signed-out account or a dead one, the email forms send what they did (#452)', async () => {
  const user = session(3600, 'second').user
  for (const [name, send] of Object.entries(EMAIL)) for (const before of ['nothing saved', 'signed out', 'dead']) {
    store.clear()
    answers = { settings, logout: () => new Response(null, { status: 204 }), 'token refresh_token': DEAD, 'token password': () => Response.json(session(3600, 'second')), signup: () => Response.json(user), recover: () => Response.json({}), verify: () => Response.json(session(3600, 'second')) }
    const auth = openAuth()
    if (before !== 'nothing saved') store.set(KEY, JSON.stringify(session(-3600, `first-${name}-${before}`)))
    if (before === 'signed out') await auth.signOut()
    await later(10)
    asked = []
    const result = await send(auth)
    assert.deepEqual(asked, [...(before === 'dead' ? ['settings', 'token refresh_token'] : []), name], before)
    assert.equal(result.status, 'ok')
    assert.equal('needsConfirmation' in result && result.needsConfirmation, name === 'signup')
    assert.equal(savedId(), name === 'signup' || name === 'recover' ? null : 'second')
  }
  // Offline with nothing saved: the form's own red message, with no check first.
  store.clear()
  answers = {}
  asked = []
  assert.deepEqual(await openAuth().signIn('b@example.com', 'secret-b'), { status: 'error', message: COULD_NOT_REACH })
  assert.deepEqual(asked, ['token password'])
})

test('signing out under any failure, then in by email as someone else, never opens the first account (#452)', async () => {
  const failures: Record<string, Answer> = {
    offline: NO_ANSWER,
    'no reply at all': () => new Promise(() => {}),
    429: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
    503: () => new Response('{}', { status: 503 }),
    'a proxy page': () => new Response('<html>', { status: 403 }),
  }
  const { toasts } = feedback()
  for (const [name, failure] of Object.entries(failures)) {
    const first = `first-${name}`
    store.clear()
    answers = { settings, 'token refresh_token': () => Response.json(session(3600, first)) }
    store.set(KEY, JSON.stringify(session(3600, first)))
    const app = mountAuth()
    await later(50)
    assert.equal(app.auth().user?.id, first)
    answers = { settings: failure, token: failure, logout: failure }
    await app.auth().signOut()
    await later(20)
    const from = app.open.length
    answers = { settings, 'token refresh_token': () => Response.json(session(3600, first)), 'token password': () => Response.json(session(3600, 'second')) }
    asked = []
    assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' }, name)
    await later(50)
    assert.deepEqual([app.auth().user?.id, savedId()], ['second', 'second'], name)
    assert.ok(!app.open.slice(from).includes(first), name)
    assert.ok(!asked.includes('settings'), `${name}: nothing saved, so no check`)
    app.unmount()
  }
  assert.deepEqual(toasts, [])
  setFeedbackListener(null)
})

test('a guest saving their account sends straight away, with no check (#452)', async () => {
  answers = { settings, 'token refresh_token': () => Response.json(guestSession(3600, 'saving')), 'token password': () => Response.json({ message: 'Invalid login credentials' }, { status: 400 }), user: () => Response.json({ ...guestSession(3600, 'saving').user, new_email: 'b@example.com' }) }
  store.set(KEY, JSON.stringify(guestSession(3600, 'saving')))
  const app = mountAuth()
  await later(50)
  assert.equal(app.auth().isGuest, true)
  asked = []
  assert.deepEqual(await app.auth().signIn('b@example.com', 'wrong-one'), { status: 'error', message: "That email and password don't match. Check both and try again." })
  assert.deepEqual(asked, ['token password'])
  assert.deepEqual(await app.auth().saveGuestWithEmail('b@example.com', 'secret-b'), { error: null, needsConfirmation: true })
  assert.deepEqual([asked, app.auth().user?.id], [['token password', 'user'], 'saving'])
  app.unmount()
})

/** The app's long waits, 20 times faster (8s for the account, up to 13s between renewals), and a clock that can be moved on. */
function fasterWaits(t: TestContext) {
  const realTimeout = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => realTimeout(run, ms > 100 ? ms / 20 : ms, ...args))
  const realNow = Date.now
  let ahead = 0
  t.mock.method(Date, 'now', () => realNow() + ahead)
  return { skip: (ms: number) => void (ahead += ms) }
}

/** The app on the welcome screen with a saved account the server won't renew, as a tap finds it. */
async function stuck(who: string, guest: boolean) {
  const app = mountAuth()
  await later(30)
  store.set(KEY, JSON.stringify((guest ? guestSession : session)(-3600, who)))
  answers = { settings, 'token refresh_token': () => Response.json({ code: 'a_code_nobody_knows' }, { status: 400 }), logout: () => new Response(null, { status: 204 }) }
  asked = []
  return app
}

test('"Use another account" asks first; cancel changes nothing, confirming ends it like a sign-out (#452)', async (t) => {
  const { skip } = fasterWaits(t)
  for (const guest of [true, false]) {
    let answer = false
    const { questions, toasts } = feedback(() => answer)
    const app = await stuck(`stuck-${guest}`, guest)
    const before = store.get(KEY)
    // Offered only once renewals have kept failing for a minute. Apple and "Try it first" lead here too.
    const signIn = () => app.auth().signIn('b@example.com', 'secret-b')
    for (const enter of [signIn, app.auth().continueAsGuest]) assert.deepEqual(await enter(), { status: 'reconnecting', guest, canLeave: false })
    assert.equal(app.auth().canLeave, false)
    skip(90_000)
    await signIn()
    await later(14_000)
    for (const enter of [signIn, app.auth().continueAsGuest]) assert.deepEqual(await enter(), { status: 'reconnecting', guest, canLeave: true })
    await later(20)
    assert.equal(app.auth().canLeave, true)
    assert.equal(await app.auth().leaveSavedAccount(), false)
    assert.deepEqual([store.get(KEY), emailSent()], [before, []], 'cancelled')
    answer = true
    asked = []
    assert.equal(await app.auth().leaveSavedAccount(), true)
    await later(20)
    assert.deepEqual([store.has(KEY), emailSent(), app.auth().user], [false, [], null], 'ended, and nobody signed in')
    assert.equal(questions.length, 2)
    assert.ok(questions.every((question) => question.focusCancel), 'opens on Cancel, not on the button that gives the account up')
    assert.equal(app.auth().canLeave, false)
    assert.match(questions[0].message!, guest ? /won't be able to get back to it, or to anything saved only in it/ : /signed out on this phone.*sign in to this account again later/)
    // Every way in now works as for a signed-out person.
    answers = { settings, 'token refresh_token': () => Response.json(session(3600, 'stuck')), 'token password': () => Response.json(session(3600, 'second')), signup: () => Response.json(guestSession(3600, 'new-guest')) }
    assert.deepEqual(await app.auth().signInWithOAuth('apple'), APP_ONLY)
    if (guest) assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
    else assert.deepEqual(await app.auth().continueAsGuest(), { status: 'ok' })
    await later(50)
    assert.equal(app.auth().user?.id, guest ? 'second' : 'new-guest')
    assert.deepEqual(toasts, [])
    app.unmount()
    // auth-js shares one refresh at a time: let the one for this account end first.
    answers = { settings, 'token refresh_token': DEAD }
    await getSupabase().auth.refreshSession({ refresh_token: 'none' })
    store.clear()
  }
  setFeedbackListener(null)
})

test('an account that comes back while the question is up is kept, whatever the answer (#452)', async () => {
  const app = await stuck('just-in-time', true)
  const { toasts } = feedback(async () => {
    answers = { settings, 'token refresh_token': () => Response.json(guestSession(3600, 'just-in-time')) }
    await getSupabase().auth.refreshSession()
    await later(30)
    return true
  })
  assert.equal(await app.auth().leaveSavedAccount(), false)
  assert.deepEqual([savedId(), app.auth().user?.id, toasts], ['just-in-time', 'just-in-time', [GUEST_STAYS]])
  app.unmount()
  setFeedbackListener(null)
})

test('leaving an account whose renewal is never answered lets the next one open at once (#452)', async () => {
  const saved = createSavedSession(() => localStorage, KEY)
  store.set(KEY, JSON.stringify(session(-3600, 'never')))
  const server = async (input: RequestInfo | URL) => (String(input).includes('grant_type=password') ? Response.json(session(3600, 'second')) : new Promise<Response>(() => {}))
  const auth = createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: KEY, storage: localStorage, detectSessionInUrl: false }, global: { fetch: saved.keepingFetch(server) } }).auth
  const open: (string | undefined)[] = []
  auth.onAuthStateChange((_, next) => void open.push(next?.user.id))
  await later(20)
  await saved.end(auth, () => auth)
  await auth.signInWithPassword({ email: 'b@example.com', password: 'secret-b' })
  await later(20)
  assert.equal(open.at(-1), 'second')
  await auth.stopAutoRefresh()
})

test('a launch still trying to renew the account someone left does not close the next one (#452)', async () => {
  feedback(() => true)
  store.set(KEY, JSON.stringify(guestSession(-3600, 'slow-launch')))
  answers = { settings: NO_ANSWER, 'token refresh_token': () => new Response('{}', { status: 503 }) }
  const app = mountAuth()
  // auth-js tries at 0, 0.2, 0.6, 1.4s...: this is between two of them.
  await later(700)
  assert.equal(app.auth().loading, false)
  assert.deepEqual([app.auth().user?.id, app.auth().away], ['slow-launch', 'unreachable'], 'opened from the phone')
  answers = { settings, 'token refresh_token': () => new Response('{}', { status: 503 }), 'token password': () => Response.json(session(3600, 'second')), logout: () => new Response(null, { status: 204 }) }
  assert.equal(await app.auth().leaveSavedAccount(), true)
  await later(20)
  assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
  await later(30)
  assert.equal(app.auth().user?.id, 'second')
  // The launch gives up now, with nothing to open.
  await later(1000)
  assert.deepEqual([app.auth().user?.id, savedId()], ['second', 'second'])
  app.unmount()
  setFeedbackListener(null)
})

// Giving a saved account up, and its last chances first (#452, round 1 of the reviews).

test('a tap after reconnecting renews afresh, whatever failed while offline, one renewal at a time (#452)', async (t) => {
  const { skip } = fasterWaits(t)
  for (const launch of ['given up', 'still trying']) {
    const { toasts } = feedback()
    store.clear()
    const app = mountAuth()
    await later(30)
    store.set(KEY, JSON.stringify(guestSession(-3600, `offline-${launch}`)))
    let running = 0
    let most = 0
    answers = {}
    const trying = getSupabase().auth.getSession()
    // Into the long pause before its last try but one: 13 seconds, or 640ms here.
    await later(13_500)
    assert.equal((await app.auth().signIn('b@example.com', 'secret-b')).status, 'reconnecting')
    if (launch === 'given up') {
      skip(30_000)
      assert.ok((await trying).error, 'auth-js remembers this failure for a minute')
    }
    answers = { settings, 'token refresh_token': async () => {
      most = Math.max(most, ++running)
      await later(20)
      running--
      return Response.json(guestSession(3600, `offline-${launch}`))
    } }
    asked = []
    const start = Date.now()
    const taps = await Promise.all([app.auth().signIn('b@example.com', 'secret-b'), app.auth().signIn('b@example.com', 'secret-b'), app.auth().recheckConnection('reconnecting')])
    assert.deepEqual([taps[0].status, taps[1].status, taps[2]], ['ok', 'ok', true], launch)
    assert.ok(Date.now() - start < 300, `${launch}: at once`)
    assert.deepEqual([asked.filter((name) => name === 'token refresh_token').length, most], [1, 1], `${launch}: one renewal`)
    await later(30)
    assert.deepEqual([app.auth().user?.id, app.auth().canLeave, toasts], [`offline-${launch}`, false, [GUEST_STAYS]])
    app.unmount()
  }
  setFeedbackListener(null)
})

test('an account may be given up only after two renewals that failed a minute apart with the server answering (#452)', async (t) => {
  const refused: Answer = () => new Response('{}', { status: 503 })
  const never: Answer = () => new Promise(() => {})
  /** Renewals and checks at set seconds, then whether the account may be given up after one more check. */
  async function mayLeave(steps: [number, 'check' | 'no check' | Answer][], askAt: number) {
    let now = 1_000_000
    const clock = t.mock.method(Date, 'now', () => now)
    const saved = createSavedSession(() => localStorage, KEY)
    let answer: Answer = refused
    const renew = saved.keepingFetch(async () => answer())
    for (const [at, step] of steps) {
      now = 1_000_000 + at * 1000
      if (step === 'check' || step === 'no check') saved.heardFromServer(step === 'check')
      else {
        answer = step
        // The tries that follow each one wait 200ms or more: too late to count.
        void renew('https://fakeproj.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: `t${at}` }) })
        await later(5)
      }
    }
    now = 1_000_000 + askAt * 1000
    saved.heardFromServer(true)
    const may = saved.wontRenew()
    clock.mock.restore()
    // Signed out of each, so its later tries stop.
    for (const [at] of steps) {
      store.set(KEY, JSON.stringify({ ...session(-3600, 'x'), refresh_token: `t${at}` }))
      await saved.end({ initialize: async () => {}, signOut: async () => {} } as never, () => ({ refreshSession: async () => ({ data: { session: null } }) }) as never)
    }
    return may
  }
  assert.equal(await mayLeave([], 100), false, 'none sent')
  assert.equal(await mayLeave([[0, 'check'], [1, refused]], 100), false, 'one')
  assert.equal(await mayLeave([[0, 'check'], [1, never]], 70), false, 'one that goes on unanswered')
  assert.equal(await mayLeave([[0, 'check'], [1, refused], [60, refused]], 62), false, 'two in less than a minute')
  assert.equal(await mayLeave([[0, 'check'], [1, refused], [61, refused]], 62), true, 'two, a minute apart')
  assert.equal(await mayLeave([[0, refused], [1, 'check'], [61, refused]], 100), false, 'one from before the server answered')
  assert.equal(await mayLeave([[0, 'check'], [1, refused], [30, 'no check'], [31, 'check'], [61, refused]], 62), false, 'the server went away in between')
  assert.equal(await mayLeave([[0, 'check'], [1, refused], [61, never]], 65), false, 'still waiting for the second')
  assert.equal(await mayLeave([[0, 'check'], [1, refused], [61, never]], 69), true, 'the second went unanswered')
  assert.equal(await mayLeave([[0, 'check'], [1, NO_ANSWER], [60, 'check'], [61, NO_ANSWER]], 62), true, 'no connection for the renewal, though the checks pass')
  assert.equal(await mayLeave([[0, 'check'], [1, NO_ANSWER], [61, NO_ANSWER]], 62), false, 'no connection, and no check lately')
})

test('a renewal that fails after the connection came back is sent again at once, without the pause (#452)', async (t) => {
  const realTimeout = globalThis.setTimeout
  // The first pause between tries (200ms), made too long for this test to sit out.
  t.mock.method(globalThis, 'setTimeout', (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => realTimeout(run, ms === 200 ? 2000 : ms, ...args))
  const saved = createSavedSession(() => localStorage, KEY)
  let calls = 0
  let answerFirst = (_: Response) => {}
  const renewing = saved.keepingFetch(() => (++calls === 1 ? new Promise((resolve) => { answerFirst = resolve }) : Promise.resolve(Response.json(session(3600, 'back')))))(
    'https://fakeproj.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: 'waiting' }) })
  await later(10)
  // The connection is heard from while the first is still out.
  saved.heardFromServer(true)
  answerFirst(new Response('{}', { status: 503 }))
  await later(50)
  assert.equal(calls, 2)
  assert.equal((await renewing).status, 200)
})

test('a renewal nobody answers is dropped after a minute, and only then is another sent (#452)', async (t) => {
  fasterWaits(t)
  const saved = createSavedSession(() => localStorage, KEY)
  const signals: AbortSignal[] = []
  const renewing = saved.keepingFetch((_, init) => {
    signals.push(init!.signal!)
    return signals.length === 1 ? new Promise(() => {}) : Promise.resolve(Response.json(session(3600, 'late')))
  })('https://fakeproj.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: 'slow' }) })
  await later(40_000)
  assert.deepEqual([signals.length, signals[0].aborted], [1, false], 'still waiting after 40 seconds')
  assert.equal((await renewing).status, 200)
  assert.deepEqual([signals.length, signals[0].aborted], [2, true])
})

test('leaving or signing out while the app is still starting lets the next account open at once (#452)', async () => {
  for (const wayIn of ['email', 'guest'] as const) for (const failure of [NO_ANSWER, () => new Response('{}', { status: 503 })] as Answer[]) {
    store.clear()
    const saved = createSavedSession(() => localStorage, KEY)
    store.set(KEY, JSON.stringify(guestSession(-3600, 'starting')))
    const server = async (input: RequestInfo | URL) => (/grant_type=password|signup/.test(String(input)) ? Response.json(session(3600, 'second')) : failure())
    const auth = createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: KEY, storage: localStorage, detectSessionInUrl: false }, global: { fetch: saved.keepingFetch(server) } }).auth
    let open: string | null = null
    auth.onAuthStateChange((_, next) => { open = next?.user.id ?? null })
    // auth-js tries at 0, 0.2, 0.6, 1.4 and 3s: this is in the pause before the last.
    await later(1600)
    await saved.end(auth, () => auth)
    await (wayIn === 'email' ? auth.signInWithPassword({ email: 'b@example.com', password: 'secret-b' }) : auth.signInAnonymously())
    await later(50)
    assert.equal(open, 'second', wayIn)
    assert.equal((await auth.getSession()).data.session?.user.id, 'second')
    await auth.stopAutoRefresh()
  }
})

test("leaving a guest account clears the wines kept from it; a guest's own sign-in still brings them (#452)", async () => {
  const { saveGuestCarryOver, offerGuestCarryOver } = (await vite.ssrLoadModule('/src/lib/guestCarryOver.ts')) as typeof import('../src/lib/guestCarryOver.ts')
  const wine = { id: 'w1', name: 'Barolo' } as never
  feedback(() => true)
  const auth = openAuth()
  answers = { settings, 'token refresh_token': () => new Response('{}', { status: 503 }) }
  store.set(KEY, JSON.stringify(guestSession(-3600, 'leaving-wines')))
  saveGuestCarryOver('leaving-wines', [wine])
  assert.equal(await auth.leaveSavedAccount(), true)
  assert.equal(offerGuestCarryOver('second'), null)
  await later(20)

  store.clear()
  answers = { settings, 'token refresh_token': () => Response.json(guestSession(3600, 'bringing')), 'token password': () => Response.json(session(3600, 'second')) }
  store.set(KEY, JSON.stringify(guestSession(3600, 'bringing')))
  const app = mountAuth()
  await later(50)
  assert.equal(app.auth().isGuest, true)
  saveGuestCarryOver('bringing', [wine])
  assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
  await later(30)
  assert.equal(app.auth().user?.id, 'second')
  assert.equal(offerGuestCarryOver('second')?.length, 1)
  app.unmount()
  setFeedbackListener(null)
})

test('"Use another account" stays through slow checks, and goes once one gets no answer (#452)', async (t) => {
  const { skip } = fasterWaits(t)
  const app = await stuck('gone-quiet', true)
  const signIn = () => app.auth().signIn('b@example.com', 'secret-b')
  await signIn()
  skip(90_000)
  await signIn()
  await later(14_000)
  await signIn()
  await later(20)
  assert.equal(app.auth().canLeave, true)
  const quiet = held()
  answers = { ...answers, settings: quiet.answer }
  const checking = app.auth().recheckConnection('reconnecting')
  for (let looks = 0; looks < 10; looks++) {
    await later(20)
    assert.equal(app.auth().canLeave, true, 'no blinking while a check is on its way')
  }
  quiet.send(Response.json({}))
  assert.equal(await checking, false)
  await later(20)
  assert.equal(app.auth().canLeave, true)
  // Gone and back: the count starts afresh.
  answers = { ...answers, settings: NO_ANSWER }
  await app.auth().recheckConnection('reconnecting')
  await later(20)
  assert.equal(app.auth().canLeave, false)
  answers = { ...answers, settings }
  await app.auth().recheckConnection('reconnecting')
  await later(20)
  assert.equal(app.auth().canLeave, false)
  answers = { settings, 'token refresh_token': DEAD }
  await getSupabase().auth.refreshSession()
  app.unmount()
})

test('signing in to the very account that was given up, or that is dead, never says "still signed in" (#452)', async () => {
  const { toasts } = feedback()
  const app = mountAuth()
  await later(30)
  store.set(KEY, JSON.stringify(session(-3600, 'same-person')))
  answers = { settings, 'token refresh_token': DEAD, 'token password': () => Response.json(session(3600, 'same-person')) }
  assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
  await later(30)
  assert.deepEqual([app.auth().user?.id, toasts], ['same-person', []])
  app.unmount()
  setFeedbackListener(null)
})

test('a saved account that opens from a reset link while an email form waits goes to the new password, with no toast (#452)', async () => {
  const { toasts } = feedback()
  const app = mountAuth()
  await later(30)
  store.set(KEY, JSON.stringify(session(-3600, 'resetting')))
  const check = held()
  answers = { settings: check.answer, 'token refresh_token': () => Response.json(session(3600, 'resetting')), verify: () => Response.json(session(3600, 'resetting')) }
  const waiting = app.auth().signIn('b@example.com', 'secret-b')
  await later(20)
  await getSupabase().auth.verifyOtp({ email: 'b@example.com', token: '123456', type: 'recovery' })
  await later(30)
  assert.deepEqual([app.auth().user?.id, app.auth().passwordRecovery], ['resetting', true])
  check.send(Response.json({}))
  await waiting
  await later(30)
  assert.deepEqual(toasts, [])
  app.unmount()
  setFeedbackListener(null)
})

test("the launch's own answer, late and empty, does not close an account opened meanwhile (#452)", async (t) => {
  const { auth } = getSupabase()
  let launch = (_: { data: { session: null }; error: null }) => {}
  const getSession = t.mock.method(auth, 'getSession', () => new Promise((resolve) => { launch = resolve as typeof launch }))
  const subscribe = auth.onAuthStateChange.bind(auth)
  let tell: Parameters<typeof subscribe>[0] = () => {}
  t.mock.method(auth, 'onAuthStateChange', (listen: typeof tell) => subscribe(tell = listen))
  const app = mountAuth()
  await later(30)
  getSession.mock.restore()
  answers = { settings, 'token password': () => Response.json(session(3600, 'opened')) }
  assert.deepEqual(await app.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
  await later(30)
  launch({ data: { session: null }, error: null })
  await later(30)
  assert.equal(app.auth().user?.id, 'opened')
  await tell('INITIAL_SESSION', null)
  await later(30)
  assert.equal(app.auth().user?.id, 'opened')
  app.unmount()
})

// A saved account opens its own cellar without a connection (#452, part B).

const DATA = /^\/(rest|storage|functions)\/v1\//
const reachedData = () => sent.filter((name) => DATA.test(name) || name === 'user')
/** Everything the app could ask of the account's data. */
const askEverything = async () => {
  const client = getSupabase()
  return Promise.all([
    client.from('wines').insert({ id: 'x' }), client.from('wines').delete().eq('id', 'x'), client.from('profiles').upsert({ id: 'x' }),
    client.functions.invoke('scan-label', { body: {} }), client.storage.from('wine-photos').upload('a.jpg', new Blob(['x'])),
  ])
}
const UNAVAILABLE: Answer = () => new Response('{}', { status: 503 })

test('a saved account opens from the phone when it cannot be confirmed, and nothing is sent for it (#452)', async () => {
  for (const [name, failure] of Object.entries({ 'no answer': NO_ANSWER, 503: UNAVAILABLE, 429: () => Response.json({}, { status: 429 }), 'a proxy page': () => new Response('<html>', { status: 403 }) } as Record<string, Answer>)) {
    for (const guest of [true, false]) {
      store.clear()
      sent = []
      answers = { settings: failure, 'token refresh_token': failure }
      const who = `away-${name}-${guest}`
      const stored = (guest ? guestSession : session)(-3600, who)
      Object.assign(stored.user, { email: guest ? undefined : 'ann@example.com', user_metadata: { display_name: 'Ann' } })
      store.set(KEY, JSON.stringify(stored))
      const app = mountAuth()
      await later(300)
      const { user, isGuest, away, session: open, loading } = app.auth()
      assert.deepEqual([user?.id, isGuest, away, open, loading], [who, guest, 'unreachable', null, false], name)
      assert.deepEqual([user?.email, user?.user_metadata.display_name], [guest ? undefined : 'ann@example.com', 'Ann'])
      // They wait for a renewal, which auth-js goes on trying.
      const asking = askEverything()
      await later(700)
      assert.deepEqual(reachedData(), [], `${name}: ${sent.join()}`)
      assert.equal(savedId(), who)
      // The server is back: the same account, now confirmed.
      answers = { settings, 'token refresh_token': () => Response.json(guest ? guestSession(3600, who) : session(3600, who)) }
      await app.auth().retryAccount()
      await later(1200)
      await app.auth().retryAccount()
      assert.deepEqual([app.auth().away, app.auth().user?.id, app.auth().session?.user.id], [null, who, who], name)
      assert.ok(app.open.every((id) => id === null || id === who))
      await asking
      app.unmount()
      await getSupabase().auth.signOut({ scope: 'local' })
    }
  }
})

startPart(2)

test('a token that runs out while the app is open stops everything until it is renewed (#452)', async (t) => {
  answers = { settings, 'token refresh_token': () => Response.json(session(3600, 'left-open')) }
  const good = session(3600, 'left-open')
  store.set(KEY, JSON.stringify(good))
  const app = mountAuth()
  await later(80)
  assert.deepEqual([app.auth().user?.id, app.auth().away], ['left-open', null])
  // An hour later, with nothing answering.
  fasterWaits(t)
  answers = { settings: UNAVAILABLE, 'token refresh_token': UNAVAILABLE }
  const realNow = Date.now
  Date.now = () => realNow() + 3_700_000
  try {
    sent = []
    page.dispatchEvent(new Event('visibilitychange'))
    for (const { error } of await askEverything()) assert.ok(error)
    await later(2700)
    assert.deepEqual([app.auth().away, app.auth().user?.id], ['unreachable', 'left-open'], 'the same account stays open')
    assert.deepEqual(reachedData(), [])
    assert.equal(await app.auth().updatePassword('another-one'), 'Connect to the internet to do this.')
    assert.deepEqual(reachedData(), [])
  } finally {
    Date.now = realNow
    app.unmount()
    answers = { settings, 'token refresh_token': DEAD }
    await getSupabase().auth.signOut({ scope: 'local' })
  }
})

test('a session the server calls dead: the open app is told, then the welcome screen says why (#452)', async () => {
  for (const guest of [true, false]) {
    store.clear()
    answers = { settings: UNAVAILABLE, 'token refresh_token': UNAVAILABLE }
    const who = `dies-${guest}`
    store.set(KEY, JSON.stringify((guest ? guestSession : session)(-3600, who)))
    const app = mountAuth()
    await later(300)
    assert.equal(app.auth().away, 'unreachable')
    answers = { settings, 'token refresh_token': DEAD }
    void app.auth().retryAccount()
    await later(1200)
    await app.auth().retryAccount()
    assert.deepEqual([app.auth().accountEnded, app.auth().user?.id, store.has(KEY)], [true, who, false], 'stays open for what is being typed')
    app.auth().leaveEndedAccount()
    await later(20)
    assert.equal(app.auth().user, null)
    assert.match(app.auth().endedNotice!, guest ? /^We couldn't reopen your guest account\./ : /^Your sign-in ran out\. Sign in again\./)
    app.unmount()
    // Still said by the next launch, and gone with the next sign-in.
    const again = mountAuth()
    await later(50)
    assert.match(again.auth().endedNotice!, /guest account|ran out/)
    answers = { settings, 'token password': () => Response.json(session(3600, 'next')) }
    assert.deepEqual(await again.auth().signIn('b@example.com', 'secret-b'), { status: 'ok' })
    await later(30)
    assert.deepEqual([again.auth().user?.id, again.auth().endedNotice], ['next', null])
    again.unmount()
    await getSupabase().auth.signOut({ scope: 'local' })
  }
})

startPart(3)

test('giving an account up sends one more renewal first, and keeps the account if it works (#452)', async () => {
  const app = await stuck('second-chance', true)
  const { toasts } = feedback(() => {
    answers = { settings, 'token refresh_token': () => Response.json(guestSession(3600, 'second-chance')) }
    return true
  })
  await app.auth().continueAsGuest()
  assert.equal(await app.auth().leaveSavedAccount(), false)
  await later(30)
  assert.deepEqual([savedId(), app.auth().user?.id, toasts], ['second-chance', 'second-chance', [GUEST_STAYS]])
  app.unmount()
  await getSupabase().auth.signOut({ scope: 'local' })

  // Without a connection nothing is given up.
  const offline = await stuck('no-signal', true)
  const said = feedback(() => {
    answers = {}
    return true
  })
  assert.equal(await offline.auth().leaveSavedAccount(), false)
  assert.deepEqual([savedId(), said.toasts], ['no-signal', ['Connect to the internet to do this.']])
  offline.unmount()
  setFeedbackListener(null)
})

test('"Use another account" ends the session on this phone only, as it says; Sign out ends every one (#452)', async () => {
  for (const [leave, scope] of [[true, 'local'], [false, 'global']] as const) {
    const saved = createSavedSession(() => localStorage, KEY)
    store.set(KEY, JSON.stringify(session(3600, 'phones')))
    const scopes: (string | null)[] = []
    const make = () => createClient('https://fakeproj.supabase.co', 'eyJ', { auth: { storageKey: `${KEY}-x`, persistSession: false, autoRefreshToken: false }, global: { fetch: async (input) => (scopes.push(new URL(String(input)).searchParams.get('scope')), new Response(null, { status: 204 })) } }).auth
    await saved.end(make(), make, !leave)
    await later(30)
    assert.deepEqual(scopes, [scope])
  }
})

test("leaving an account never takes another guest's wines with it, and says what stays unsent (#452)", async () => {
  const { saveGuestCarryOver, offerGuestCarryOver } = (await vite.ssrLoadModule('/src/lib/guestCarryOver.ts')) as typeof import('../src/lib/guestCarryOver.ts')
  const { queueUpsert, saveOutbox } = (await vite.ssrLoadModule('/src/lib/cellarSync.ts')) as typeof import('../src/lib/cellarSync.ts')
  const wine = { id: 'w1', name: 'Barolo' } as never
  for (const guest of [false, true]) {
    store.clear()
    const { questions, dismissed } = feedback(() => true)
    const auth = openAuth()
    const who = `leaves-${guest}`
    answers = { settings, 'token refresh_token': UNAVAILABLE }
    store.set(KEY, JSON.stringify((guest ? guestSession : session)(-3600, who)))
    // A guest whose session died, waiting for this account's answer to "Bring your wines with you?".
    saveGuestCarryOver('dead-guest', [wine])
    assert.equal(offerGuestCarryOver(who, () => 'w2', guest)?.length, 1)
    saveOutbox(who, queueUpsert([], { id: 'w3', name: 'Unsent' } as never))
    assert.equal(await auth.leaveSavedAccount(), true)
    assert.equal(dismissed.times, 1, 'a toast about that account goes with it')
    if (guest) {
      // It can't be got back to, so the wines go on to whoever comes next.
      assert.deepEqual(offerGuestCarryOver('next')?.map((w) => w.name), ['Barolo'])
    } else {
      assert.equal(questions[0].message, "You'll be signed out on this phone. You can sign in to this account again later. 1 change hasn't reached your account. It stays on this phone until you sign in to it again.")
      assert.equal(offerGuestCarryOver('next'), null)
      assert.deepEqual(offerGuestCarryOver(who)?.map((w) => w.name), ['Barolo'], 'still there on signing in again')
    }
    await later(20)
  }
  setFeedbackListener(null)
})

/** Opens the app on a saved account. */
async function launched(stored: ReturnType<typeof session>) {
  // A real launch starts afresh: end what an earlier test left of a failed renewal.
  const now = answers
  answers = { 'token refresh_token': () => Response.json(session(3600, 'earlier')) }
  await getSupabase().auth.refreshSession({ refresh_token: 'earlier-token' })
  await getSupabase().auth.signOut({ scope: 'local' })
  answers = now
  store.set(KEY, JSON.stringify(stored))
  sent = []
  const app = mountAuth()
  await later(60)
  return app
}
const PROFILE = '/rest/v1/profiles'
const WINES = '/rest/v1/wines'

test('an account whose token is good is never locked because only the connection check is slow or failing (#452)', async () => {
  for (const [name, check] of Object.entries({ 'takes seconds': async () => (await later(5000), Response.json({})), 'never answers': () => new Promise<Response>(() => {}), 503: UNAVAILABLE, 429: () => Response.json({}, { status: 429 }) } as Record<string, Answer>)) {
    store.clear()
    const who = `good-${name}`
    answers = { settings: check, 'token refresh_token': () => Response.json(session(3600, who)), [PROFILE]: () => Response.json([{ id: who }]), [WINES]: () => Response.json([]) }
    const app = await launched(session(3600, who))
    for (let waited = 0; waited < 3200; waited += 100) {
      assert.equal(app.auth().away, null, `${name}: ${waited}ms`)
      await later(100)
    }
    assert.equal((await getSupabase().from('wines').select('*')).error, null, `${name}: its requests go out`)
    app.unmount()
    await getSupabase().auth.signOut({ scope: 'local' })
  }
})

test('a lock on a good token lifts with the first request that gets through, whatever the check says (#452)', async () => {
  // Nothing answers: away.
  answers = { settings: UNAVAILABLE, 'token refresh_token': UNAVAILABLE, [PROFILE]: UNAVAILABLE }
  const app = await launched(session(3600, 'locked'))
  await later(250)
  assert.equal(app.auth().away, 'unreachable')
  // The account answers again; the check still doesn't.
  answers = { settings: UNAVAILABLE, 'token refresh_token': UNAVAILABLE, [PROFILE]: () => Response.json([{ id: 'locked' }]) }
  await app.auth().retryAccount()
  await later(20)
  assert.deepEqual([app.auth().away, app.auth().user?.id], [null, 'locked'])
  app.unmount()
  await getSupabase().auth.signOut({ scope: 'local' })
})

test('a renewal that is only slow opens the saved wines without calling the account unreachable (#452)', async () => {
  // The check may answer, or fail before the renewal is back.
  for (const check of [settings, UNAVAILABLE]) {
    const slow = held()
    answers = { settings: check, 'token refresh_token': slow.answer }
    const app = await launched(session(-3600, 'slowly'))
    await later(2700)
    assert.deepEqual([app.auth().away, app.auth().user?.id], ['connecting', 'slowly'])
    const asking = askEverything()
    await later(200)
    assert.deepEqual(reachedData(), [], 'and sends nothing for it')
    slow.send(Response.json(session(3600, 'slowly')))
    await later(50)
    assert.deepEqual([app.auth().away, app.auth().session?.user.id], [null, 'slowly'])
    await asking
    app.unmount()
    await getSupabase().auth.signOut({ scope: 'local' })
  }
})

test('a renewal nobody answers is called unreachable within nine seconds (#452)', async () => {
  const never = held()
  answers = { settings, 'token refresh_token': never.answer }
  const app = await launched(session(-3600, 'hangs'))
  await later(8700)
  assert.equal(app.auth().away, 'unreachable')
  never.send(Response.json(session(3600, 'hangs')))
  await later(50)
  assert.equal(app.auth().away, null)
  app.unmount()
  await getSupabase().auth.signOut({ scope: 'local' })
})
