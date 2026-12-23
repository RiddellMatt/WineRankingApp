// Stopping ads used to leave a start already under way running, so Google's
// consent form or Apple's tracking prompt could open over "Time to update"
// (#495). Runs the real bannerAds.ts with a stand-in for the phone and AdMob.
import assert from 'node:assert/strict'
import { after, test, type TestContext } from 'node:test'
import { createServer } from 'vite'

type Call = 'requestConsentInfo' | 'showConsentForm' | 'trackingAuthorizationStatus' | 'requestTrackingAuthorization' | 'initialize' | 'showBanner' | 'removeBanner' | 'addListener'

const REQUIRED = { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false }
const OBTAINED = { status: 'OBTAINED', isConsentFormAvailable: true, canRequestAds: true }

/** The phone: what it was asked, what it remembers, and answers held back. */
const phone = {
  calls: [] as string[],
  consent: REQUIRED as typeof REQUIRED,
  tracking: 'notDetermined',
  npa: [] as boolean[],
  listeners: new Set<{ event: string; heard: (data: unknown) => void }>(),
  held: new Map<Call, Promise<void>[]>(),
}
const answers: Record<Call, (...args: never[]) => unknown> = {
  requestConsentInfo: () => phone.consent,
  showConsentForm: () => (phone.consent = OBTAINED),
  trackingAuthorizationStatus: () => ({ status: phone.tracking }),
  requestTrackingAuthorization: () => void (phone.tracking = 'authorized'),
  initialize: () => undefined,
  showBanner: (options: { npa: boolean }) => void phone.npa.push(options.npa),
  removeBanner: () => undefined,
  addListener: (event: string, heard: (data: unknown) => void) => {
    const listener = { event, heard }
    phone.listeners.add(listener)
    return { remove: async () => void phone.listeners.delete(listener) }
  },
}
const AdMob = Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, async (...args: never[]) => {
  phone.calls.push(name)
  await phone.held.get(name as Call)?.shift()
  return answer(...args)
}]))

/** Holds back the next answer to `name` until it is let go or fails. */
function hold(name: Call) {
  let release = () => {}
  let fail = (_: Error) => {}
  const wait = new Promise<void>((resolve, reject) => { release = resolve; fail = reject })
  phone.held.set(name, [...(phone.held.get(name) ?? []), wait])
  return { release: () => release(), fail: () => fail(new Error('no signal')) }
}

const classes = new Set<string>()
const element = () => ({ style: {}, remove() {}, getBoundingClientRect: () => ({ height: 83 }) })
Object.assign(globalThis, {
  fakeAdMob: AdMob,
  window: globalThis,
  getComputedStyle: () => ({ getPropertyValue: () => '34px' }),
  document: {
    createElement: element,
    documentElement: {
      appendChild() {},
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add: (...names: string[]) => names.forEach((name) => classes.add(name)),
        remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
        contains: (name: string) => classes.has(name),
      },
    },
  },
})

const FAKES: Record<string, string> = {
  '@capacitor/core': "export const Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, isPluginAvailable: () => true }",
  '@capacitor-community/admob': `
    export const AdMob = globalThis.fakeAdMob
    export const AdmobConsentStatus = { REQUIRED: 'REQUIRED' }
    export const BannerAdPluginEvents = { SizeChanged: 'size', Loaded: 'loaded', FailedToLoad: 'failed' }
    export const BannerAdPosition = { BOTTOM_CENTER: 'BOTTOM_CENTER' }
    export const BannerAdSize = { BANNER: 'BANNER', ADAPTIVE_BANNER: 'ADAPTIVE_BANNER' }`,
}
// Real ad units: test units skip both prompts.
process.env.VITE_ADMOB_TEST_MODE = 'false'
const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  ssr: { noExternal: Object.keys(FAKES) },
  plugins: [{
    name: 'fakes',
    enforce: 'pre',
    resolveId: (id) => (Object.hasOwn(FAKES, id) ? `\0${id}` : undefined),
    load: (id) => (id.startsWith('\0') ? FAKES[id.slice(1)] : undefined),
  }],
})
after(() => vite.close())

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
}

/** A fresh install on an iPhone: neither question answered yet. */
async function install(t: TestContext) {
  Object.assign(phone, { calls: [], consent: REQUIRED, tracking: 'notDetermined', npa: [], listeners: new Set(), held: new Map() })
  classes.clear()
  classes.add('native-app').add('native-ios-tab-bar')
  t.mock.method(console, 'info', () => {})
  t.mock.method(console, 'warn', () => {})
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  vite.moduleGraph.invalidateAll()
  const ads = (await vite.ssrLoadModule('/src/lib/bannerAds.ts')) as typeof import('../src/lib/bannerAds.ts')
  const debug = (await vite.ssrLoadModule('/src/lib/bannerAdDebug.ts')) as typeof import('../src/lib/bannerAdDebug.ts')
  return {
    ...ads,
    phase: () => debug.getBannerAdDebugState().phase,
    /** Everything asked of AdMob since the last look, without the listeners. */
    asked() {
      const calls = phone.calls.filter((name) => name !== 'addListener')
      phone.calls = []
      return calls
    },
    async wait(ms: number) {
      await settle()
      for (let left = ms; left > 0; left -= 50) {
        t.mock.timers.tick(Math.min(50, left))
        await settle()
      }
    },
    /** What the phone tells the app about the banner. */
    say(event: string, data: unknown = {}) {
      for (const listener of [...phone.listeners]) if (listener.event === event) listener.heard(data)
    },
    slot: () => classes.has('show-banner-ad'),
  }
}

const FULL_START = ['requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'trackingAuthorizationStatus', 'initialize', 'showBanner']

/** Where a start can be waiting when ads are stopped, and what a new start then still has to ask. */
const STOPS: { at: Call; criterion: string; before: string[]; next: string[] }[] = [
  { at: 'requestConsentInfo', criterion: '1: the consent info is pending', before: FULL_START.slice(0, 1), next: FULL_START },
  { at: 'showConsentForm', criterion: '2: the consent form is up', before: FULL_START.slice(0, 2), next: FULL_START.toSpliced(1, 1) },
  { at: 'trackingAuthorizationStatus', criterion: '3: the tracking status is pending', before: FULL_START.slice(0, 3), next: FULL_START.toSpliced(1, 1) },
  { at: 'requestTrackingAuthorization', criterion: '4: the tracking prompt is up', before: FULL_START.slice(0, 4), next: ['requestConsentInfo', 'trackingAuthorizationStatus', 'initialize', 'showBanner'] },
]

for (const { at, criterion, before, next } of STOPS) {
  test(`criterion ${criterion} when ads stop, then nothing more opens (#495)`, async (t) => {
    const app = await install(t)
    const held = hold(at)
    void app.startBannerAds()
    await app.wait(0)
    assert.deepEqual(app.asked(), before)

    void app.stopBannerAds()
    await app.wait(0)
    held.release()
    await app.wait(20_000)
    assert.deepEqual(app.asked(), ['removeBanner'])
    assert.deepEqual([phone.listeners.size, app.slot(), app.phase()], [0, false, 'stopped'])

    // Criterion 5: whatever is still unanswered is asked again, and the banner shows.
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), next)
    assert.deepEqual(phone.npa, [false])
    app.say('size', { height: 62 })
    assert.deepEqual([phone.listeners.size, app.slot(), app.phase()], [3, true, 'loaded'])
  })
}

const WAITS: Call[] = ['addListener', 'requestConsentInfo', 'showConsentForm', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'initialize', 'showBanner']
const ENDS = {
  resolves: (held: ReturnType<typeof hold>) => held.release(),
  rejects: (held: ReturnType<typeof hold>) => held.fail(),
  'times out': () => {},
}
for (const at of WAITS) {
  for (const [how, end] of Object.entries(ENDS)) {
    // These two have no time limit, and adding a listener doesn't fail.
    if (how === 'times out' && (at === 'addListener' || at === 'showBanner')) continue
    if (how === 'rejects' && at === 'addListener') continue
    test(`criterion 6: stopped at ${at} and started again, the old start ${how} and leaves the new one alone (#495)`, async (t) => {
      const app = await install(t)
      const held = hold(at)
      void app.startBannerAds()
      await app.wait(at === 'showBanner' ? 3_000 : 0)
      assert.equal(phone.calls.at(-1), at)
      app.asked()

      // Together, as when the block lifts at once: the stop hasn't finished when the new start begins.
      void app.stopBannerAds()
      void app.startBannerAds()
      await app.wait(0)
      // Banners take turns, so the new one waits for an old one still on its way to the phone.
      if (at !== 'showBanner') {
        await app.wait(3_000)
        app.say('size', { height: 62 })
        assert.deepEqual([app.phase(), app.slot()], ['loaded', true])
      }
      end(held)
      await app.wait(3_000)
      app.say('size', { height: 62 })
      await app.wait(130_000)

      const asked = app.asked()
      assert.equal(asked[0], 'removeBanner')
      assert.deepEqual(asked.filter((name) => name === 'initialize' || name === 'showBanner'), ['initialize', 'showBanner'])
      assert.deepEqual([phone.listeners.size, app.slot(), app.phase()], [3, true, 'loaded'])
      // Still running and personalised: another start does nothing, and a stop takes the banner away.
      assert.equal(phone.npa.at(-1), false)
      await app.startBannerAds()
      assert.deepEqual(app.asked(), [])
      await app.stopBannerAds()
      assert.deepEqual([app.asked(), phone.listeners.size, app.slot()], [['removeBanner'], 0, false])
    })
  }
}

test('criterion 7: with no stop, the order and timing are as before (#495)', async (t) => {
  const app = await install(t)
  void app.startBannerAds()
  await app.wait(0)
  // Everything up to the SDK with no wait; the banner then waits only for the tab bar to settle.
  assert.deepEqual(app.asked(), FULL_START.slice(0, -1))
  await app.wait(100)
  assert.deepEqual(app.asked(), [])
  await app.wait(50)
  assert.deepEqual(app.asked(), ['showBanner'])
  assert.deepEqual(phone.npa, [false])
})

for (const how of ['rejects', 'times out'] as const) {
  test(`criterion 7: a consent check that ${how} still continues, with non-personalised ads (#495)`, async (t) => {
    const app = await install(t)
    const held = hold('requestConsentInfo')
    void app.startBannerAds()
    await app.wait(0)
    ENDS[how](held)
    await app.wait(how === 'rejects' ? 1_000 : 13_000)
    assert.deepEqual(app.asked(), ['requestConsentInfo', 'initialize', 'showBanner'])
    assert.deepEqual(phone.npa, [true])
  })
}
