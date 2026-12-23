// A crash while the app is starting used to sit behind the launch image for
// about 17 seconds (#495). Runs the real crash page, launch overlay, launch
// timing and native start-up, with a stand-in for the phone.
import assert from 'node:assert/strict'
import { after, test, type TestContext } from 'node:test'
import type { ReactNode } from 'react'
import { createServer } from 'vite'

/** Enough of a page for React to draw on, and to read back what it drew. */
class FakeNode extends EventTarget {
  childNodes: FakeNode[] = []
  parentNode: FakeNode | null = null
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  ownerDocument = page
  className = ''
  dataset = {}
  classList = { add() {}, remove() {}, toggle() {} }
  style: Record<string, unknown> = { setProperty() {}, removeProperty() {} }
  nodeType: number
  nodeName: string
  text: string
  constructor(nodeName: string, nodeType = 1, text = '') {
    super()
    this.nodeName = nodeName
    this.nodeType = nodeType
    this.text = text
  }
  get tagName() { return this.nodeName }
  get textContent(): string { return this.text + this.childNodes.map((child) => child.textContent).join('') }
  set textContent(value: string) { this.childNodes = []; this.text = value }
  setAttribute(name: string, value: string) { if (name === 'class') this.className = value }
  removeAttribute() {}
  appendChild(child: FakeNode) { return this.insertBefore(child, null) }
  insertBefore(child: FakeNode, before: FakeNode | null) {
    child.parentNode?.removeChild(child)
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child)
    child.parentNode = this
    return child
  }
  removeChild(child: FakeNode) {
    this.childNodes = this.childNodes.filter((node) => node !== child)
    child.parentNode = null
    return child
  }
  decode() { return Promise.resolve() }
}
const page = Object.assign(new EventTarget(), {
  nodeType: 9,
  activeElement: null,
  defaultView: globalThis,
  createElement: (name: string) => new FakeNode(name.toUpperCase()),
  createTextNode: (text: string) => new FakeNode('#text', 3, text),
  querySelector: () => null,
  querySelectorAll: () => [],
}) as EventTarget & Record<string, unknown>
page.documentElement = new FakeNode('HTML')
page.body = new FakeNode('BODY')

/** What the phone does, and what it was asked. Replaced for every test. */
const phone = {
  platform: 'ios' as 'ios' | 'web',
  hides: 0,
  hide: () => Promise.resolve() as Promise<unknown>,
  launchUrl: () => Promise.resolve(undefined) as Promise<unknown>,
  reported: [] as { message: string; source: unknown }[],
}
const events = new EventTarget()
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  phone,
  document: page,
  window: globalThis,
  HTMLIFrameElement: class {},
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (draw: () => void) => setImmediate(draw),
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
})

const FAKES: Record<string, string> = {
  '@capacitor/splash-screen': 'export const SplashScreen = { hide: () => { phone.hides++; return phone.hide() } }',
  '@capacitor/app': 'export const App = { getLaunchUrl: () => phone.launchUrl(), addListener: async () => {} }',
  '@capacitor/status-bar': "export const StatusBar = { setStyle: async () => {}, setBackgroundColor: async () => {} }; export const Style = { Light: 'LIGHT', Dark: 'DARK' }",
  platform: "export const isNativeApp = () => phone.platform !== 'web'; export const nativePlatform = () => phone.platform",
  analytics: 'export const captureError = (error, context) => phone.reported.push({ message: error.message, source: context.source })',
  appIcon: 'export const initAppIcon = async () => {}',
  dynamicType: 'export const applyDynamicType = () => {}',
  mobileOAuth: 'export const completeOAuthFromUrl = async () => false; export const listenForOAuthBrowserDismiss = () => {}',
  passwordRecovery: 'export const completePasswordResetFromUrl = async () => false',
  referrals: 'export const captureReferralFromUrl = () => {}',
  supabase: 'export const getSupabase = () => ({})',
}
const vite = await createServer({
  configFile: false,
  envDir: false,
  logLevel: 'error',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  ssr: { noExternal: Object.keys(FAKES).filter((id) => id.startsWith('@')) },
  plugins: [{
    name: 'fakes',
    enforce: 'pre',
    resolveId: (id) => {
      const name = id.startsWith('@') ? id : id.match(/^\.{1,2}\/(?:lib\/)?(\w+)$/)?.[1]
      return name && Object.hasOwn(FAKES, name) ? `\0${name}` : undefined
    },
    load: (id) => (id.startsWith('\0') ? FAKES[id.slice(1)] : undefined),
  }],
})
after(() => vite.close())

const { act, createElement, Fragment } = await import('react')
const { createRoot } = await import('react-dom/client')

const rejections: unknown[] = []
process.on('unhandledRejection', (reason) => rejections.push(reason))

/** Lets everything that is ready finish, without moving the clock. */
const settle = () => act(async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
})

/** A freshly started app: nothing hidden, no time gone by. */
async function start(t: TestContext, set: Partial<typeof phone> = {}) {
  Object.assign(phone, { platform: 'ios', hides: 0, hide: async () => {}, launchUrl: async () => undefined, reported: [] }, set)
  rejections.length = 0
  t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  vite.moduleGraph.invalidateAll()
  const splash = (await vite.ssrLoadModule('/src/lib/nativeSplash.ts')) as typeof import('../src/lib/nativeSplash.ts')
  const { initNativeShell } = (await vite.ssrLoadModule('/src/mobile/initNativeShell.ts')) as typeof import('../src/mobile/initNativeShell.ts')
  const { AppErrorBoundary } = (await vite.ssrLoadModule('/src/components/AppErrorBoundary.tsx')) as typeof import('../src/components/AppErrorBoundary.tsx')
  const { AppLaunchOverlay } = (await vite.ssrLoadModule('/src/components/AppLaunchOverlay.tsx')) as typeof import('../src/components/AppLaunchOverlay.tsx')

  const host = new FakeNode('DIV')
  const root = createRoot(host as unknown as Element)
  t.after(() => act(async () => root.unmount()))
  const told: string[] = []
  splash.onLaunchComplete(() => told.push('early'))

  function App({ broken }: { broken: boolean }): ReactNode {
    if (broken) throw new Error('boom')
    return 'cellar'
  }
  return {
    splash,
    told,
    shell: () => void initNativeShell(),
    /** As in main.tsx: the overlay goes when the app crashes. */
    render: (broken: boolean) => act(async () => root.render(
      createElement(AppErrorBoundary, null, createElement(Fragment, null, createElement(App, { broken }), createElement(AppLaunchOverlay))),
    )),
    screen: () => host.textContent,
    overlay: () => host.childNodes.find((node) => node.className.includes('app-launch-overlay'))?.className.trim() ?? 'gone',
    async wait(ms: number) {
      for (let left = ms; left > 0; left -= 20) {
        t.mock.timers.tick(Math.min(20, left))
        await settle()
      }
    },
  }
}

const CRASH_PAGE = /^Something went wrong/

test('a crash at launch hides the launch image at once, with no timer (#495)', async (t) => {
  const app = await start(t)
  app.shell()
  await app.render(true)
  await settle()
  assert.equal(phone.hides, 1)
  assert.match(app.screen(), CRASH_PAGE)
  assert.deepEqual(phone.reported, [{ message: 'boom', source: 'render' }])
})

test('the launch then counts as finished, for listeners before and after (#495)', async (t) => {
  const app = await start(t)
  await app.render(true)
  assert.equal(app.splash.isLaunchSequenceComplete(), true)
  app.splash.onLaunchComplete(() => app.told.push('late'))
  assert.deepEqual(app.told, ['early', 'late'])
})

test('the launch image is hidden a second time, in case iOS dropped the first (#495)', async (t) => {
  const app = await start(t)
  await app.render(true)
  await app.wait(980)
  assert.equal(phone.hides, 1)
  await app.wait(20)
  assert.equal(phone.hides, 2)
})

test('the 12-second timer does nothing after a crash at launch (#495)', async (t) => {
  const app = await start(t)
  app.shell()
  await app.render(true)
  await app.wait(2000)
  const { hides } = phone
  await app.wait(18000)
  assert.equal(phone.hides, hides)
  assert.deepEqual(app.told, ['early'])
  assert.deepEqual(rejections, [])
})

test('a crash after launch leaves the launch image alone (#495)', async (t) => {
  const app = await start(t)
  app.shell()
  await app.render(false)
  void app.splash.hideNativeSplashOnce()
  await app.wait(5000)
  assert.equal(phone.hides, 1)
  await app.render(true)
  assert.match(app.screen(), CRASH_PAGE)
  await app.wait(15000)
  assert.equal(phone.hides, 1)
  assert.deepEqual(app.told, ['early'])
  assert.deepEqual(rejections, [])
})

test('a crash on the web never asks for the launch image (#495)', async (t) => {
  const app = await start(t, { platform: 'web' })
  app.shell()
  await app.render(true)
  await app.wait(20000)
  assert.match(app.screen(), CRASH_PAGE)
  assert.equal(phone.hides, 0)
  assert.deepEqual(rejections, [])
})

// Waiting for the overlay, holding the wordmark, fading it out.
for (const [when, before, overlayUp] of [['before the overlay is up', 1000, false], ['while the wordmark holds', 1000, true], ['during the fade', 3700, true]] as const) {
  test(`a crash during the normal hide, ${when}, ends hidden and is told once (#495)`, async (t) => {
    const app = await start(t)
    app.shell()
    if (overlayUp) await app.render(false)
    void app.splash.hideNativeSplashOnce()
    await app.wait(before)
    assert.deepEqual(app.told, [])
    const { hides } = phone
    await app.render(true)
    assert.equal(phone.hides, hides + 1)
    assert.equal(app.splash.isLaunchSequenceComplete(), true)
    await app.wait(20000)
    assert.equal(phone.hides, hides + 2, 'the interrupted hide asks for nothing more')
    assert.match(app.screen(), CRASH_PAGE)
    assert.deepEqual(app.told, ['early'])
    assert.deepEqual(rejections, [])
  })
}

for (const [what, hide] of [['refuses', () => Promise.reject(new Error('no plugin'))], ['never answers', () => new Promise(() => {})]] as const) {
  test(`a phone that ${what} to hide the image still gets the crash page and the report (#495)`, async (t) => {
    const app = await start(t, { hide })
    app.shell()
    await app.render(true)
    assert.equal(app.splash.isLaunchSequenceComplete(), true)
    assert.deepEqual(app.told, ['early'])
    assert.match(app.screen(), CRASH_PAGE)
    assert.deepEqual(phone.reported, [{ message: 'boom', source: 'render' }])
    await app.wait(13000)
    assert.deepEqual(rejections, [])
  })
}

test('the 12-second timer still hides the image when the launch link never arrives (#495)', async (t) => {
  const app = await start(t, { launchUrl: () => new Promise(() => {}) })
  app.shell()
  await app.render(false)
  await app.wait(11980)
  assert.equal(phone.hides, 0)
  await app.wait(20)
  assert.equal(phone.hides, 1)
  await app.wait(500)
  assert.deepEqual(app.told, ['early'])
  assert.equal(app.overlay(), 'gone')
})

test('a launch with no crash holds 3.5 seconds, then fades for half a second (#495)', async (t) => {
  const app = await start(t)
  app.shell()
  await app.render(false)
  void app.splash.hideNativeSplashOnce()
  await settle()
  assert.equal(phone.hides, 1)
  await app.wait(3480)
  assert.equal(app.overlay(), 'app-launch-overlay')
  await app.wait(20)
  assert.equal(app.overlay(), 'app-launch-overlay app-launch-overlay--exit')
  await app.wait(480)
  assert.deepEqual(app.told, [])
  assert.equal(app.overlay(), 'app-launch-overlay app-launch-overlay--exit')
  await app.wait(20)
  assert.equal(app.overlay(), 'gone')
  assert.deepEqual(app.told, ['early'])
  await app.wait(10000)
  assert.equal(phone.hides, 1)
  assert.equal(app.screen(), 'cellar')
})
