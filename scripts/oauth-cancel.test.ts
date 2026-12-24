/**
 * Closing the sign-in browser (#458): the real src/lib/mobileOAuth.ts with a
 * fake Browser plugin and auth client, on a clock the test moves. What the
 * screens do with it is in `npm run harness:check -- browser-`.
 */
import assert from 'node:assert/strict'
import test, { after, afterEach, beforeEach, mock } from 'node:test'
import { createServer } from 'vite'

const GRACE_MS = 900
const said: string[] = []
const page = Object.assign(new EventTarget(), { setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) })
for (const event of ['success', 'error', 'cancel']) {
  page.addEventListener(`decanti:oauth-${event}`, (heard) => said.push([event, (heard as CustomEvent).detail].filter(Boolean).join(': ')))
}

let finished = () => {}
let opened: string[] = []
let openFails = false
let exchanged: string[] = []
let sessionReads = 0
/** A guest saving their account always has a session; nobody on the welcome screen has. */
let session: { user: object } | null
let exchange: () => Promise<{ error: null }>
const auth = {
  getSession: async () => (sessionReads++, { data: { session } }),
  linkIdentity: async ({ provider }: { provider: string }) => ({ data: { url: `https://auth.test/link/${provider}`, flowId: null }, error: null }),
  signInWithOAuth: async ({ provider }: { provider: string }) => ({ data: { url: `https://auth.test/signin/${provider}`, flowId: null }, error: null }),
  exchangeCodeForSession: (code: string) => (exchanged.push(code), exchange()),
}
const Browser = {
  addListener: async (_: string, listener: () => void) => void (finished = listener),
  open: async ({ url }: { url: string }) => {
    if (openFails) throw new Error('Unable to display URL')
    opened.push(url)
  },
  close: async () => { throw new Error('No active window to close!') },
}
Object.assign(globalThis, { window: page, fakes: { Browser, auth } })

const FAKES: Record<string, string> = {
  '@capacitor/browser': 'export const { Browser } = globalThis.fakes',
  './platform': "export const isNativeApp = () => true; export const nativePlatform = () => 'ios'",
  './supabase': 'export const getSupabase = () => globalThis.fakes',
}
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
  ssr: { noExternal: ['@capacitor/browser'] },
  plugins: [{ name: 'fakes', enforce: 'pre', resolveId: (id) => (id in FAKES ? `\0${id}` : undefined), load: (id) => FAKES[id.slice(1)] }],
})
after(() => vite.close())
const { startNativeOAuth, completeOAuthFromUrl, listenForOAuthBrowserDismiss } = (await vite.ssrLoadModule('/src/lib/mobileOAuth.ts')) as typeof import('../src/lib/mobileOAuth.ts')
listenForOAuthBrowserDismiss()

/** Moves the clock, then lets every promise that is ready finish. */
async function wait(ms: number) {
  mock.timers.tick(ms)
  await new Promise((resolve) => setImmediate(resolve))
}
let codes = 0
const redirect = () => `com.northline.decanti://login-callback?code=code-${++codes}`

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] })
  exchange = async () => ({ error: null })
  session = { user: { is_anonymous: true } }
  openFails = false
  said.length = 0
  opened = []
  exchanged = []
  sessionReads = 0
})
afterEach(() => mock.timers.reset())

test('a closed browser is a cancel, once and without an error, whoever is signed in (#458)', async () => {
  for (const [provider, link] of [['google', true], ['apple', true], ['google', false], ['apple', false]] as const) {
    said.length = 0
    session = link ? { user: { is_anonymous: true } } : null
    assert.equal(await startNativeOAuth(provider, { link }), null)
    finished()
    await wait(GRACE_MS - 1)
    assert.deepEqual(said, [], 'the redirect may still be on its way')
    await wait(1)
    assert.deepEqual(said, ['cancel'], `${provider}, link ${link}`)
    // Android can report the same close twice.
    finished()
    await wait(5000)
    assert.deepEqual(said, ['cancel'])
  }
  assert.equal(sessionReads, 0, 'reading the session can wait for the network')
  assert.equal(opened.length, 4)
})

test('a redirect that comes after the cancel still completes the sign-in (#458)', async () => {
  await startNativeOAuth('google', { link: true })
  finished()
  await wait(GRACE_MS)
  assert.deepEqual(said, ['cancel'])
  await wait(20_000)
  const url = redirect()
  assert.equal(await completeOAuthFromUrl(url), true)
  await completeOAuthFromUrl(url)
  await wait(5000)
  assert.deepEqual([said, exchanged.length], [['cancel', 'success'], 1])
})

test('a sign-in that finishes is never a cancel: redirect before the close, after it, or still being exchanged (#458)', async () => {
  for (const order of ['redirect first', 'close first', 'slow exchange']) {
    said.length = 0
    exchanged = []
    let answer = () => {}
    exchange = () => new Promise((resolve) => { answer = () => resolve({ error: null }) })
    await startNativeOAuth('google', { link: true })
    if (order === 'close first') {
      finished()
      await wait(GRACE_MS - 1)
    }
    const url = redirect()
    const done = completeOAuthFromUrl(url)
    // Android can deliver the same redirect twice.
    void completeOAuthFromUrl(url)
    if (order !== 'close first') finished()
    await wait(order === 'slow exchange' ? 10_000 : 0)
    assert.deepEqual(said, [], order)
    answer()
    await done
    await wait(5000)
    assert.deepEqual([said, exchanged.length], [['success'], 1], order)
  }
})

test("a redirect with an error says so, and an earlier close doesn't cancel the next try (#458)", async () => {
  await startNativeOAuth('google', { link: true })
  finished()
  await wait(300)
  await completeOAuthFromUrl('com.northline.decanti://login-callback?error=server_error&error_description=Provider+is+down')
  assert.equal(said.length, 1)
  assert.match(said[0], /^error: /)
  await startNativeOAuth('google', { link: true })
  await wait(5000)
  assert.equal(said.length, 1, 'the second browser is still open')
  finished()
  await wait(GRACE_MS)
  assert.deepEqual([said.slice(1), exchanged], [['cancel'], []])
})

test('a browser closed with no sign-in waiting changes nothing (#458)', async () => {
  const closeALink = async () => {
    said.length = 0
    finished()
    await wait(5000)
    assert.deepEqual(said, [])
  }
  await closeALink()
  await startNativeOAuth('google', { link: true })
  finished()
  await wait(GRACE_MS)
  await closeALink()
  await startNativeOAuth('google')
  await completeOAuthFromUrl(redirect())
  await closeALink()
  session = null
  openFails = true
  await assert.rejects(startNativeOAuth('google'))
  await closeALink()
})
