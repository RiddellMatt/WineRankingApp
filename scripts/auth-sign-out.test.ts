/**
 * The app's real AuthProvider and Supabase client over a fake server (#428):
 * signing out, then each way in. Most tests render to a string, so effects don't
 * run and state doesn't change; the functions it hands out are the real ones.
 * `mountAuth` runs the effects too, to see which account the app would open.
 */
import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'
import { createSavedSession } from '../src/lib/savedSession.ts'
import { GUEST_FAILED } from '../src/lib/supabaseConfig.ts'
import type { useAuth } from '../src/context/AuthContext.tsx'

const KEY = 'sb-fakeproj-auth-token'
const APP_ONLY = { status: 'error', message: 'Google and Apple sign-in work in the Decanti app.' }
const jwt = (exp: number, who: string) => ['{"alg":"HS256"}', JSON.stringify({ exp, sub: who }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
const session = (expiresIn: number, who: string) => {
  const expires_at = Math.floor(Date.now() / 1000) + expiresIn
  return { access_token: jwt(expires_at, who), refresh_token: `${who}-token`, token_type: 'bearer', expires_in: 3600, expires_at, user: { id: who, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }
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
globalThis.fetch = async (input) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  const name = url.pathname.replace('/auth/v1/', '')
  sent.push(name)
  return (answers[name] ?? NO_ANSWER)()
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const context = (await vite.ssrLoadModule('/src/context/AuthContext.tsx')) as typeof import('../src/context/AuthContext.tsx')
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
})

test('Try it first checks the connection and the saved account before a sign-up (#428)', async () => {
  const auth = openAuth()
  assert.deepEqual(await auth.continueAsGuest(), { status: 'offline' })
  assert.deepEqual(sent, ['settings'])
  // Saved and still good: put back, never replaced.
  store.set(KEY, JSON.stringify(session(3600, 'kept')))
  answers = { settings }
  for (const enter of [auth.continueAsGuest, () => auth.signInWithOAuth('apple'), () => auth.signInWithOAuth('google')]) assert.deepEqual(await enter(), { status: 'ok' })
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

      answers = { settings, token: () => Response.json(session(3600, 'old')), signup: () => Response.json(session(3600, 'new-guest')) }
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
  await auth.signOut()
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
  const refresh = () => keeping('https://fakeproj.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: 'leaving-token' }) })
  const refused = async (response: Response) => assert.deepEqual([response.status, (await response.json()).code], [400, 'refresh_token_not_found'])

  const onItsWay = refresh()
  store.set(KEY, JSON.stringify(session(-3600, 'leaving')))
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

test('on a phone, where storage takes a moment, a refresh being saved during the sign-out is undone (#428)', async () => {
  // A logout that is never answered must not leave the session on the phone until it gives up.
  const logouts = { answered: () => new Response(null, { status: 204 }), unanswered: () => new Promise<Response>(() => {}) }
  // Preferences answers calls one at a time, in order.
  for (const [logout, answer] of Object.entries(logouts)) for (let delay = 0; delay < 14; delay++) {
    const disk = new Map([[KEY, JSON.stringify(session(-3600, 'leaving'))]])
    let queue = Promise.resolve()
    const call = <T>(run: () => T) => {
      const done = queue.then(() => later(1)).then(run)
      queue = done.then(() => {})
      return done
    }
    const storage = { getItem: (k: string) => call(() => disk.get(k) ?? null), setItem: (k: string, v: string) => call(() => void disk.set(k, v)), removeItem: (k: string) => call(() => void disk.delete(k)) }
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
