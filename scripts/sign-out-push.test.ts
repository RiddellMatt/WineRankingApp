/**
 * Signing out turns notifications off on that phone (#646): the app's real
 * AuthProvider, Supabase client and push code, over a fake server and a fake
 * push plugin. `Shell` passes the hook what App.tsx does; the wiring in App.tsx
 * itself is walked by scripts/harness/checks/sign-out-push.mjs.
 */
import assert from 'node:assert/strict'
import test, { after, afterEach, beforeEach } from 'node:test'
import { createElement } from 'react'
import { createServer } from 'vite'
import type { useAuth } from '../src/context/AuthContext.tsx'

/** Where the native build keeps the session: Preferences, whose browser version is localStorage. */
const SESSION = 'CapacitorStorage.decanti.auth.sb-fakeproj-auth-token'
const INSTALL = 'decanti.push-install.v1'
const TOKEN = 'PHONE-TOKEN'
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(what: string, ready: () => unknown): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (ready()) return
    await later(10)
  }
  assert.fail(`never happened: ${what}. Seen: ${log.join(', ')}`)
}

const jwt = (exp: number, who: string) => ['{"alg":"HS256"}', JSON.stringify({ exp, sub: who }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
let sessions = 0
/** Each with its own refresh token: one that was signed out never opens the app again. */
const session = (who: string, expiresIn = 3600) => {
  const expires_at = Math.floor(Date.now() / 1000) + expiresIn
  return { access_token: jwt(expires_at, who), refresh_token: `${who}-token-${++sessions}`, token_type: 'bearer', expires_in: 3600, expires_at, user: { id: who, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } }
}
const whose = (init?: RequestInit) => {
  const token = new Headers(init?.headers).get('authorization')?.split('.')[1]
  return token ? (JSON.parse(Buffer.from(token, 'base64url').toString()) as { sub: string }).sub : 'nobody'
}

const store = new Map<string, string>()
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => {
    if (k === SESSION && stuckSession) throw new Error('storage is stuck')
    if (k === SESSION && store.has(k)) log.push('session gone')
    store.delete(k)
  },
}
/** What the phone and the server were asked, in order. */
let log: string[] = []
let online = true
let stuckSession = false
let permission: 'granted' | 'prompt' = 'granted'
/** The phone hands over its token by itself; off to do it by hand with `giveToken`. */
let tokenComes = true
let removal: () => Promise<Response> = async () => Response.json({ ok: true })
let registration: () => Promise<Response> = async () => Response.json({ ok: true })
/** Whose the server thinks this phone is. */
let owner: string | null = null
/** Who the next password sign-in is. */
let signsIn = 'ben'
let refresh: () => Promise<Response> = async () => Response.json(session('ann'))

/** The phone's side of Capacitor's bridge, for this one plugin. */
const heard = new Map<string, Map<string, (data: unknown) => void>>()
const giveToken = () => heard.get('registration')?.forEach((listen) => listen({ value: TOKEN }))
const calls: Record<string, () => unknown> = {
  checkPermissions: () => ({ receive: permission }),
  requestPermissions: () => (log.push('asked permission'), (permission = 'granted'), { receive: 'granted' }),
  register: () => {
    log.push('phone on')
    if (tokenComes) setTimeout(giveToken, 1)
  },
  unregister: () => void log.push('phone off'),
}
let listeners = 0
const bridge = {
  PluginHeaders: [{ name: 'PushNotifications', methods: [...Object.keys(calls).map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }],
  nativePromise: async (_plugin: string, method: string) => calls[method]!(),
  nativeCallback: async (_plugin: string, method: string, options: { eventName: string; callbackId?: string }, listen: (data: unknown) => void) => {
    const listening = heard.get(options.eventName) ?? new Map()
    heard.set(options.eventName, listening)
    if (method === 'removeListener') return void listening.delete(options.callbackId)
    const id = String(++listeners)
    listening.set(id, listen)
    return id
  },
}

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
const phone = { name: 'ios' }
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { get onLine() { return online }, userAgent: 'test' } })
Object.assign(globalThis, {
  localStorage, document: page, BroadcastChannel: undefined, CapacitorCustomPlatform: phone, Capacitor: bridge,
  window: Object.assign(new EventTarget(), { localStorage, location: new URL('http://localhost/'), document: page, HTMLIFrameElement: class {} }),
})

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (!online) throw new TypeError('Load failed')
  if (url.pathname.endsWith('/register-push-token')) {
    const body = JSON.parse(String(init?.body)) as { token: string; remove?: boolean }
    assert.equal(body.token, TOKEN)
    const who = whose(init)
    log.push(`server ${body.remove ? 'forgets' : 'knows'} ${who}`)
    const response = await (body.remove ? removal() : registration())
    if (response.ok && !body.remove) owner = who
    else if (response.ok && owner === who) owner = null
    return response
  }
  if (url.pathname.endsWith('/token')) return url.searchParams.get('grant_type') === 'password' ? Response.json(session(signsIn)) : refresh()
  if (url.pathname.endsWith('/settings')) return Response.json({})
  if (url.pathname.endsWith('/logout')) return new Response(null, { status: 204 })
  return Response.json([])
}

const vite = await createServer({ configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom', define: {
  __HARNESS__: 'false', 'import.meta.env.VITE_SUPABASE_URL': '"https://fakeproj.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"eyJfake"',
} })
after(() => vite.close())
const context = (await vite.ssrLoadModule('/src/context/AuthContext.tsx')) as typeof import('../src/context/AuthContext.tsx')
const { getSupabase } = (await vite.ssrLoadModule('/src/lib/supabase.ts')) as typeof import('../src/lib/supabase.ts')
const push = (await vite.ssrLoadModule('/src/lib/pushNotifications.ts')) as typeof import('../src/lib/pushNotifications.ts')
const { usePushNotifications } = (await vite.ssrLoadModule('/src/lib/usePushNotifications.ts')) as typeof import('../src/lib/usePushNotifications.ts')
const { createRoot } = await import('react-dom/client')

let close = () => {}
/** Opens the app: the provider and the hook, drawing nothing. */
function launch() {
  let auth: ReturnType<typeof useAuth> | null = null
  const Shell = () => {
    auth = context.useAuth()
    const { user, away, loading, configured } = auth
    usePushNotifications({ userId: (configured && user?.id) || null, online: Boolean(user) && !away, signedOut: configured && !loading && !user })
    return null
  }
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }) as never)
  root.render(createElement(context.AuthProvider, null, createElement(Shell)))
  close = () => root.unmount()
  return { auth: () => auth!, signOut: () => push.signOutOfPush(() => auth!.signOut()) }
}
const save = (who: string, expiresIn?: number) => store.set(SESSION, JSON.stringify(session(who, expiresIn)))
/** The app open with Ann signed in and her notifications on. */
async function signedIn() {
  save('ann')
  const app = launch()
  await until('Ann registered', () => log.includes('server knows ann'))
  log = []
  return app
}

beforeEach(async () => {
  online = true
  stuckSession = false
  permission = 'granted'
  tokenComes = true
  phone.name = 'ios'
  removal = async () => Response.json({ ok: true })
  registration = async () => Response.json({ ok: true })
  owner = null
  signsIn = 'ben'
  refresh = async () => Response.json(session('ann'))
  await getSupabase().auth.initialize()
  store.clear()
  log = []
})
afterEach(async () => {
  close()
  await later(20)
})

test('signing out: the server forgets the phone while the account still works, then the session goes, then the phone is off', async () => {
  const app = await signedIn()
  await app.signOut()
  await until('phone off', () => log.includes('phone off'))
  assert.deepEqual([...new Set(log)], ['server forgets ann', 'session gone', 'phone off'])
  assert.equal(app.auth().user, null)
})

test('signing out offline asks the server nothing, waits for nothing, and the phone is off', async () => {
  const app = await signedIn()
  online = false
  const start = Date.now()
  await app.signOut()
  assert.ok(Date.now() - start < 500, 'at once')
  await until('phone off', () => log.includes('phone off'))
  assert.equal(log.some((line) => line.startsWith('server')), false)
})

test('a server that never answers holds a sign-out 2 seconds at most and is then left behind; an error or a refusal does not stop it', async () => {
  const answers: Record<string, typeof removal> = {
    500: async () => new Response('{}', { status: 500 }),
    401: async () => Response.json({ error: 'no' }, { status: 401 }),
    dropped: async () => { throw new TypeError('Load failed') },
    'no answer': () => new Promise(() => {}),
  }
  for (const [name, answer] of Object.entries(answers)) {
    const app = await signedIn()
    removal = answer
    const start = Date.now()
    await app.signOut()
    const took = Date.now() - start
    if (name === 'no answer') assert.ok(took >= 1900 && took < 2500, `${name}: ${took} ms`)
    else assert.ok(took < 500, `${name}: ${took} ms`)
    await until(`${name}: phone off`, () => log.includes('phone off'))
    close()
    await later(20)
    log = []
  }
})

test('leaving a saved account, which signs out on this phone only, turns the phone off too', async () => {
  const app = await signedIn()
  // What leaveSavedAccount ends with; it doesn't go through App.tsx.
  await app.auth().signOut()
  await until('phone off', () => log.includes('phone off'))
  assert.equal(log.includes('session gone'), true)
})

test('signing in again turns them on without asking, for the new account only', async () => {
  const app = await signedIn()
  await app.signOut()
  await until('phone off', () => log.includes('phone off'))
  log = []
  await app.auth().signIn('ben@example.com', 'secret')
  await until('Ben registered', () => log.includes('server knows ben'))
  await later(50)
  assert.deepEqual(log, ['phone on', 'server knows ben'])
})

test('a slow, failing or offline start with a saved account turns nothing off', async () => {
  const starts: Record<string, () => void> = {
    offline: () => { online = false },
    'renewal never answered': () => { refresh = () => new Promise(() => {}) },
    'renewal failing': () => { refresh = async () => new Response('{}', { status: 503 }) },
  }
  for (const [name, begin] of Object.entries(starts)) {
    begin()
    save('ann', -3600)
    const app = launch()
    // It opens the saved account by itself after 2.5 seconds at most.
    await until(`${name}: opened`, () => app.auth()?.user?.id === 'ann')
    await later(100)
    assert.ok(app.auth().away, `${name}: the account is out of reach`)
    assert.equal(log.includes('phone off'), false, name)
    // An app that looks signed out while an account is still saved doesn't either.
    await push.turnOffPushNotifications()
    assert.equal(log.includes('phone off'), false, name)
    // Ends the renewal still on its way.
    await app.auth().signOut()
    close()
    await later(20)
    online = true
    log = []
  }
})

test('a launch that finds no saved account turns the phone off, once', async () => {
  launch()
  await until('phone off', () => log.includes('phone off'))
  await later(50)
  assert.deepEqual(log, ['phone off'])
})

test('Android: only an install that once had a token is touched, as the plugin closes an app built without Firebase', async () => {
  phone.name = 'android'
  await push.turnOffPushNotifications()
  assert.deepEqual(log, [])
  store.set(INSTALL, 'secret')
  await push.turnOffPushNotifications()
  assert.deepEqual(log, ['phone off'])
})

test('a token that arrives after signing out began is not registered again', async () => {
  tokenComes = false
  save('ann')
  const app = launch()
  await until('phone on', () => log.includes('phone on'))
  const listening = [...(heard.get('registration')?.values() ?? [])]
  await app.signOut()
  for (const listen of listening) listen({ value: TOKEN })
  await until('phone off', () => log.includes('phone off'))
  assert.equal(log.some((line) => line.startsWith('server knows')), false)
})

test('a second tap while the server is asked does not sign out twice', async () => {
  await signedIn()
  let outs = 0
  const out = async () => void outs++
  await Promise.all([push.signOutOfPush(out), push.signOutOfPush(out)])
  assert.equal(outs, 1)
})

test('a sign-out that fails leaves the phone registered', async () => {
  const app = await signedIn()
  stuckSession = true
  await assert.rejects(app.signOut())
  stuckSession = false
  await until('Ann registered again', () => log.includes('server knows ann'))
  assert.equal(log.includes('phone off'), false)
})

const fails = async () => new Response('{}', { status: 500 })
const phoneState = () => log.filter((line) => line.startsWith('phone')).at(-1)

test('a new account whose registration is not saved is not left on for push, and gets it saved on reconnect or resume', async () => {
  const comesBack = {
    reconnect: () => window.dispatchEvent(new Event('online')),
    resume: () => page.dispatchEvent(new Event('visibilitychange')),
  }
  for (const [name, back] of Object.entries(comesBack)) {
    registration = async () => Response.json({ ok: true })
    removal = async () => Response.json({ ok: true })
    const app = await signedIn()
    removal = fails
    await app.signOut()
    await until('phone off', () => log.includes('phone off'))
    log = []
    registration = fails
    await app.auth().signIn('ben@example.com', 'secret')
    await until('turned off again', () => phoneState() === 'phone off')
    await later(100)
    assert.deepEqual(log, ['phone on', 'server knows ben', 'phone off'], `${name}: once, with no loop`)
    assert.equal(owner, 'ann', name)
    registration = async () => Response.json({ ok: true })
    log = []
    back()
    await until(`${name}: Ben saved`, () => owner === 'ben')
    await later(50)
    assert.deepEqual(log, ['phone on', 'server knows ben'], name)
    // Saved: coming back again sends nothing.
    back()
    await later(50)
    assert.deepEqual(log, ['phone on', 'server knows ben'], name)
    close()
    await later(20)
    store.clear()
    log = []
  }
})

test('a failed renewal of a registration the server already saved for this account turns nothing off, and is tried again', async () => {
  await signedIn()
  close()
  await later(20)
  registration = fails
  launch()
  await until('asked again', () => log.includes('server knows ann'))
  await later(100)
  assert.equal(log.includes('phone off'), false)
  log = []
  page.dispatchEvent(new Event('visibilitychange'))
  await until('tried again', () => log.includes('server knows ann'))
})

test('a removal carried out after signing in again does not undo the new registration', async () => {
  const app = await signedIn()
  let carryOut = () => {}
  removal = () => new Promise((resolve) => (carryOut = () => resolve(Response.json({ ok: true }))))
  await app.signOut()
  await until('phone off', () => log.includes('phone off'))
  log = []
  signsIn = 'ann'
  await app.auth().signIn('ann@example.com', 'secret')
  await until('Ann registered', () => log.includes('server knows ann'))
  await later(50)
  log = []
  // The server only now carries the removal out, undoing the registration above.
  carryOut()
  await until('saved once more', () => log.includes('server knows ann'))
  await later(50)
  assert.equal(owner, 'ann')
  assert.deepEqual(log, ['server knows ann'])
})
