// Stopping ads used to leave a start already under way running, so Google's
// consent form or Apple's tracking prompt could open over "Time to update"
// (#495). A tab change while ads were starting also asked for a banner before
// those questions were answered (#546). A failed consent check then asked for an
// ad anyway, and nobody could reopen their choices (#558).
// Runs the real bannerAds.ts with a stand-in for the phone and AdMob.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import { createServer } from 'vite'
// @ts-expect-error plain JavaScript, no types
import { patchConsentState } from './patch-admob-consent-state.mjs'

type Call = 'getConsentState' | 'showPrivacyOptionsForm' | 'requestConsentInfo' | 'showConsentForm' | 'trackingAuthorizationStatus' | 'requestTrackingAuthorization' | 'initialize' | 'showBanner' | 'removeBanner' | 'addListener'

const REQUIRED = { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED', gdprApplies: 1, purposeConsents: '' }
const OBTAINED = { ...REQUIRED, status: 'OBTAINED', canRequestAds: true, purposeConsents: '1111111111' }
/** Answered, with everything turned down. Google may still serve limited ads. */
const REFUSED = { ...OBTAINED, purposeConsents: '0000000000' }
const NOT_REQUIRED = { ...REQUIRED, status: 'NOT_REQUIRED', isConsentFormAvailable: false, canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED', gdprApplies: 0 }
/** Before any check has ever worked. */
const UNKNOWN = { ...NOT_REQUIRED, status: 'UNKNOWN', canRequestAds: false, privacyOptionsRequirementStatus: 'UNKNOWN' }

/** The phone: what it was asked, what it remembers, and answers held back. */
const phone = {
  platform: 'ios' as 'ios' | 'android',
  calls: [] as string[],
  /** Google's answer to the next check, and what the SDK on the phone holds: at first, the last session's answer. */
  consent: REQUIRED as typeof REQUIRED,
  stored: UNKNOWN as typeof REQUIRED,
  checked: false,
  checkOptions: [] as unknown[],
  privacyAnswer: REFUSED as typeof REQUIRED,
  formAnswer: OBTAINED as typeof REQUIRED,
  tracking: 'notDetermined',
  npa: [] as boolean[],
  margins: [] as number[],
  /** The plugin on an iPhone never answers a banner asked for before this. */
  initialized: false,
  /** What the banner has to clear: the iPhone's safe area, or Android's menu. */
  bottom: 34,
  listeners: new Set<{ event: string; heard: (data: unknown) => void }>(),
  held: new Map<Call, Promise<void>[]>(),
}
const answers: Record<Call, (...args: never[]) => unknown> = {
  requestConsentInfo: () => (phone.stored = phone.consent),
  // As Google documents it: no ads before this session's check was asked for, whatever is stored.
  getConsentState: () => ({ ...phone.stored, canRequestAds: phone.checked && phone.stored.canRequestAds }),
  showConsentForm: () => (phone.stored = phone.consent = phone.formAnswer),
  showPrivacyOptionsForm: () => void (phone.stored = phone.consent = phone.privacyAnswer),
  trackingAuthorizationStatus: () => ({ status: phone.tracking }),
  requestTrackingAuthorization: () => void (phone.tracking = 'authorized'),
  initialize: () => void (phone.initialized = true),
  showBanner: (options: { npa: boolean; margin: number }) => {
    if (phone.platform === 'ios' && !phone.initialized) return new Promise(() => {})
    phone.npa.push(options.npa)
    phone.margins.push(options.margin)
  },
  removeBanner: () => undefined,
  addListener: (event: string, heard: (data: unknown) => void) => {
    const listener = { event, heard }
    phone.listeners.add(listener)
    return { remove: async () => void phone.listeners.delete(listener) }
  },
}
const AdMob = Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, async (...args: never[]) => {
  phone.calls.push(name)
  if (name === 'requestConsentInfo') {
    phone.checked = true
    phone.checkOptions.push(args[0])
  }
  await phone.held.get(name as Call)?.shift()
  return answer(...args)
}]))

/** Holds back the next answer to `name` until it is let go or fails. */
function hold(name: Call) {
  let release = () => {}
  let fail = (_: Error) => {}
  const wait = new Promise<void>((resolve, reject) => { release = resolve; fail = reject })
  // It may fail before anything waits for it.
  wait.catch(() => {})
  phone.held.set(name, [...(phone.held.get(name) ?? []), wait])
  return { release: () => release(), fail: (message = 'no signal') => fail(new Error(message)) }
}

const classes = new Set<string>()
const element = () => ({ style: {}, remove() {}, getBoundingClientRect: () => ({ height: 83 }) })
class HTMLElement {
  querySelector() { return null }
  getBoundingClientRect() { return { height: phone.bottom, top: 667 - phone.bottom } }
}
Object.assign(globalThis, {
  fakeAdMob: AdMob,
  fakePhone: phone,
  HTMLElement,
  innerHeight: 667,
  window: globalThis,
  getComputedStyle: () => ({ getPropertyValue: () => `${phone.bottom}px` }),
  document: {
    createElement: element,
    querySelector: () => (phone.platform === 'android' ? new HTMLElement() : null),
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
  '@capacitor/core': "export const Capacitor = { getPlatform: () => globalThis.fakePhone.platform, isNativePlatform: () => true, isPluginAvailable: () => true }",
  '@capacitor-community/admob': `
    export const AdMob = globalThis.fakeAdMob
    export const AdmobConsentStatus = { REQUIRED: 'REQUIRED' }
    export const BannerAdPluginEvents = { SizeChanged: 'size', Loaded: 'loaded', FailedToLoad: 'failed' }
    export const BannerAdPosition = { BOTTOM_CENTER: 'BOTTOM_CENTER' }
    export const BannerAdSize = { BANNER: 'BANNER', ADAPTIVE_BANNER: 'ADAPTIVE_BANNER' }`,
}
const QA_ENV = { VITE_ADMOB_CONSENT_GEOGRAPHY: 'eea', VITE_ADMOB_CONSENT_TEST_DEVICES: 'ABC, DEF' }
const serve = (env: Record<string, string>) => createServer({
  configFile: false,
  define: Object.fromEntries(Object.entries(env).map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)])),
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
// Real ad units, as in a release, with the QA switch left on by mistake.
const vite = await serve({ VITE_ADMOB_TEST_MODE: 'false', ...QA_ENV })
const testAds = await serve({ VITE_ADMOB_TEST_MODE: 'true', ...QA_ENV })
after(() => Promise.all([vite.close(), testAds.close()]))

const setOnline = (onLine: boolean) => Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true })

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
}

/** A fresh install, on an iPhone unless said: neither question answered yet. */
async function install(t: TestContext, platform: typeof phone.platform = 'ios', server = vite) {
  Object.assign(phone, { platform, formAnswer: OBTAINED, margins: [], initialized: false, bottom: platform === 'ios' ? 34 : 80, calls: [], consent: REQUIRED, stored: UNKNOWN, checked: false, checkOptions: [], privacyAnswer: REFUSED, tracking: 'notDetermined', npa: [], listeners: new Set(), held: new Map() })
  classes.clear()
  classes.add('native-app')
  if (platform === 'ios') classes.add('native-ios-tab-bar')
  t.mock.method(console, 'info', () => {})
  t.mock.method(console, 'warn', () => {})
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  server.moduleGraph.invalidateAll()
  const ads = (await server.ssrLoadModule('/src/lib/bannerAds.ts')) as typeof import('../src/lib/bannerAds.ts')
  const debug = (await server.ssrLoadModule('/src/lib/bannerAdDebug.ts')) as typeof import('../src/lib/bannerAdDebug.ts')
  const consent = (await server.ssrLoadModule('/src/lib/adConsent.ts')) as typeof import('../src/lib/adConsent.ts')
  const feedback = (await server.ssrLoadModule('/src/lib/feedback.ts')) as typeof import('../src/lib/feedback.ts')
  const toasts: string[] = []
  feedback.setFeedbackListener({ toast: ({ message }) => void toasts.push(message), confirm() {}, dismiss() {} })
  setOnline(true)
  return {
    ...ads,
    ...consent,
    toasts,
    phase: () => debug.getBannerAdDebugState().phase,
    /** Everything asked of AdMob since the last look, without the listeners and the reads of the SDK's own state. */
    asked() {
      const calls = phone.calls.filter((name) => name !== 'addListener' && name !== 'getConsentState')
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
  { at: 'requestConsentInfo', criterion: '1: the consent info is pending', before: FULL_START.slice(0, 1), next: FULL_START.slice(1) },
  { at: 'showConsentForm', criterion: '2: the consent form is up', before: FULL_START.slice(0, 2), next: FULL_START.slice(2) },
  { at: 'trackingAuthorizationStatus', criterion: '3: the tracking status is pending', before: FULL_START.slice(0, 3), next: FULL_START.slice(2) },
  { at: 'requestTrackingAuthorization', criterion: '4: the tracking prompt is up', before: FULL_START.slice(0, 4), next: ['trackingAuthorizationStatus', 'initialize', 'showBanner'] },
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

    // Criterion 5: whatever is still unanswered is asked again, except the launch's one consent check, and the banner shows.
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), next)
    assert.deepEqual(phone.npa, [false])
    app.say('size', { height: 62 })
    assert.deepEqual([phone.listeners.size, app.slot(), app.phase()], [3, true, 'loaded'])
  })
}

// The consent check and form are shared between starts; see #558 below.
const WAITS: Call[] = ['addListener', 'trackingAuthorizationStatus', 'requestTrackingAuthorization', 'initialize', 'showBanner']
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

/** A tab change or the iPhone tab bar settling, which move the banner, given time to do it. */
async function refresh(app: Awaited<ReturnType<typeof install>>) {
  void app.refreshBannerMargin(true)
  await app.wait(3_000)
}
const banners = (calls: string[]) => calls.filter((name) => name === 'showBanner' || name === 'removeBanner')
const BLOCKED = { ...REQUIRED, isConsentFormAvailable: false }

/** How long each wait may stay open; a listener has no limit. */
const LIMITS: [Call, number][] = [
  ['addListener', 60_000],
  ['requestConsentInfo', 12_000],
  ['showConsentForm', 120_000],
  ['trackingAuthorizationStatus', 5_000],
  ['requestTrackingAuthorization', 120_000],
  ['initialize', 15_000],
]

for (const platform of ['ios', 'android'] as const) {
  const limits = LIMITS.filter(([at]) => platform === 'ios' || !at.includes('racking'))
  for (const [at, limit] of limits) {
    test(`${platform}, criterion 1: a tab change while waiting at ${at} asks for no banner (#546)`, async (t) => {
      const app = await install(t, platform)
      const held = hold(at)
      void app.startBannerAds()
      await app.wait(0)
      assert.equal(phone.calls.at(-1), at)
      for (let waited = 0; waited + 3_000 < limit; waited += 3_000) {
        await refresh(app)
        assert.deepEqual([banners(app.asked()), app.slot()], [[], false])
      }
      // One just before the answer isn't saved for later either: the start asks for its own banner.
      void app.refreshBannerMargin(true)
      held.release()
      await app.wait(3_000)
      assert.deepEqual(banners(app.asked()), ['showBanner'])
      assert.deepEqual(phone.npa, [false])
    })
  }

  test(`${platform}, criterion 2: a fresh install with tab changes during the questions gets one banner after them (#546)`, async (t) => {
    const app = await install(t, platform)
    const questions = limits.filter(([at]) => at !== 'addListener').map(([at]) => hold(at))
    void app.startBannerAds()
    for (const question of questions) {
      await refresh(app)
      question.release()
    }
    await app.wait(0)
    await refresh(app)
    const asked = app.asked()
    assert.deepEqual(banners(asked), ['showBanner'])
    assert.deepEqual(asked.slice(-2), ['initialize', 'showBanner'])
    assert.deepEqual(phone.npa, [false])
    app.say('size', { height: 62 })
    assert.deepEqual([app.phase(), app.slot()], ['loaded', true])
  })

  test(`${platform}, criterion 3: a returning person with a 2 s consent check gets the banner (#546)`, async (t) => {
    const app = await install(t, platform)
    Object.assign(phone, { consent: OBTAINED, stored: OBTAINED, tracking: 'authorized' })
    const held = hold('requestConsentInfo')
    void app.startBannerAds()
    await app.wait(1_000)
    void app.refreshBannerMargin(true)
    await app.wait(1_000)
    assert.deepEqual([app.asked(), app.slot()], [['requestConsentInfo'], false])
    held.release()
    await app.wait(3_000)
    const tracking = platform === 'ios' ? ['trackingAuthorizationStatus'] : []
    assert.deepEqual(app.asked(), [...tracking, 'initialize', 'showBanner'])
    assert.deepEqual(phone.npa, [false])
    app.say('size', { height: 62 })
    assert.deepEqual([app.phase(), app.slot()], ['loaded', true])
  })

  for (const at of ['requestConsentInfo', 'showConsentForm'] as const) {
    test(`${platform}, criterion 5: ads blocked by the answer to ${at} never ask for a banner (#546)`, async (t) => {
      const app = await install(t, platform)
      phone[at === 'showConsentForm' ? 'formAnswer' : 'consent'] = BLOCKED
      const held = hold(at)
      void app.startBannerAds()
      await refresh(app)
      assert.deepEqual([banners(app.asked()), app.slot()], [[], false])
      held.release()
      await app.wait(3_000)
      await refresh(app)
      assert.deepEqual([app.asked(), app.slot(), app.phase()], [[], false, 'blocked'])
    })
  }

  test(`${platform}, criterion 6: once shown, the banner moves once for a new margin and not for the same one (#546)`, async (t) => {
    const app = await install(t, platform)
    void app.startBannerAds()
    await app.wait(3_000)
    app.say('size', { height: 62 })
    app.asked()
    await refresh(app)
    assert.deepEqual(app.asked(), [])

    phone.bottom += 20
    void app.refreshBannerMargin(true)
    await refresh(app)
    assert.deepEqual(app.asked(), ['removeBanner', 'showBanner'])
    assert.equal(phone.margins.length, 2)
    assert.equal(phone.margins[1] - phone.margins[0], 20)
    app.say('size', { height: 62 })
    await refresh(app)
    assert.deepEqual(app.asked(), [])
  })

  for (const at of ['initialize'] as const) {
    test(`${platform}, criterion 7: stopped and started again, a tab change while waiting at ${at} asks for no banner (#546)`, async (t) => {
      const app = await install(t, platform)
      void app.startBannerAds()
      await app.wait(3_000)
      app.say('size', { height: 62 })
      // Still on its way when ads stop.
      void app.refreshBannerMargin(true)
      await app.stopBannerAds()
      app.asked()

      const held = hold(at)
      void app.startBannerAds()
      await refresh(app)
      assert.deepEqual([banners(app.asked()), app.slot()], [[], false])
      held.release()
      await app.wait(3_000)
      assert.deepEqual(banners(app.asked()), ['showBanner'])
      assert.deepEqual(phone.npa, [false, false])
    })
  }

  for (const how of ['rejects', 'times out'] as const) {
    test(`${platform}, criterion 8: after initialize ${how}, a tab change asks for no banner (#546)`, async (t) => {
      const app = await install(t, platform)
      const held = hold('initialize')
      void app.startBannerAds()
      await app.wait(0)
      ENDS[how](held)
      await app.wait(16_000)
      assert.equal(app.asked().at(-1), 'initialize')
      await refresh(app)
      assert.deepEqual([app.asked(), app.slot(), app.phase()], [[], false, 'error'])
    })
  }
}

// Google's consent rules (#558). Criteria are the ones in the issue's spec.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

for (const platform of ['ios', 'android'] as const) {
  const tracking = platform === 'ios' ? ['trackingAuthorizationStatus'] : []
  const asks = platform === 'ios' ? [...tracking, 'requestTrackingAuthorization', ...tracking] : []

  test(`${platform}, criteria 1 and 7: the launch check alone shows no form, prompt or ad, and only REQUIRED shows the row (#558)`, async (t) => {
    for (const [consent, row] of [[REQUIRED, true], [OBTAINED, true], [NOT_REQUIRED, false], [UNKNOWN, false]] as const) {
      const app = await install(t, platform)
      phone.consent = consent
      assert.equal(app.adPrivacyChoicesRequired(), false)
      void app.updateAdConsent()
      await app.wait(20_000)
      void app.updateAdConsent()
      await app.wait(0)
      assert.deepEqual([app.asked(), app.adPrivacyChoicesRequired(), app.slot()], [['requestConsentInfo'], row, false])
      t.mock.timers.reset()
      t.mock.restoreAll()
    }
  })

  test(`${platform}, criterion 1: a banner starting during or after the launch check doesn't ask again (#558)`, async (t) => {
    const app = await install(t, platform)
    const held = hold('requestConsentInfo')
    void app.updateAdConsent()
    void app.startBannerAds()
    await app.wait(1_000)
    assert.deepEqual(app.asked(), ['requestConsentInfo'])
    held.release()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['showConsentForm', ...asks, 'initialize', 'showBanner'])
  })

  for (const at of ['requestConsentInfo', 'showConsentForm'] as const) {
    for (const how of ['rejects', 'times out'] as const) {
      test(`${platform}, criteria 3 and 4: ${at} ${how} on a first launch, then no ad, no slot and no message (#558)`, async (t) => {
        const app = await install(t, platform)
        const held = hold(at)
        void app.startBannerAds()
        await app.wait(1_000)
        void app.refreshBannerMargin(true)
        await app.wait(10_000)
        ENDS[how](held)
        await app.wait(130_000)
        await refresh(app)
        assert.equal(app.asked().at(-1), at)
        assert.deepEqual([phone.npa, app.slot(), app.toasts], [[], false, []])
      })
    }
  }

  for (const how of ['rejects', 'times out'] as const) {
    test(`${platform}, criterion 3: a check that ${how} uses the last session's answer (#558)`, async (t) => {
      const app = await install(t, platform)
      Object.assign(phone, { stored: OBTAINED, tracking: 'authorized' })
      const held = hold('requestConsentInfo')
      void app.startBannerAds()
      await app.wait(1_000)
      assert.deepEqual([app.asked(), app.slot()], [['requestConsentInfo'], false])
      ENDS[how](held)
      await app.wait(how === 'rejects' ? 3_000 : 15_000)
      assert.deepEqual(app.asked(), [...tracking, 'initialize', 'showBanner'])
      assert.equal(app.adPrivacyChoicesRequired(), true)
    })
  }

  test(`${platform}, criterion 4: a banner that has to move isn't asked for again once ads aren't allowed (#558)`, async (t) => {
    const app = await install(t, platform)
    void app.startBannerAds()
    await app.wait(3_000)
    app.say('size', { height: 62 })
    app.asked()
    phone.stored = REQUIRED
    phone.bottom += 20
    await refresh(app)
    assert.deepEqual([app.asked(), app.slot()], [['removeBanner'], false])
  })

  test(`${platform}, criterion 4: a state that can't be read asks for no ad (#558)`, async (t) => {
    const app = await install(t, platform)
    phone.consent = OBTAINED
    for (let i = 0; i < 3; i++) hold('getConsentState').fail()
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual([app.asked(), app.slot(), app.phase()], [['requestConsentInfo'], false, 'blocked'])
  })

  for (const [name, answer, banner] of [['consented', OBTAINED, true], ['left unanswered', REQUIRED, false]] as const) {
    test(`${platform}, criterion 5: a form open for 5 minutes, then ${name}, ${banner ? 'gives one banner' : 'gives none'} (#558)`, async (t) => {
      const app = await install(t, platform)
      phone.formAnswer = answer
      const form = hold('showConsentForm')
      void app.startBannerAds()
      for (let minute = 0; minute < 5; minute++) {
        await app.wait(57_000)
        await refresh(app)
      }
      assert.deepEqual([app.asked(), app.slot()], [['requestConsentInfo', 'showConsentForm'], false])
      form.release()
      await app.wait(3_000)
      assert.deepEqual(app.asked(), banner ? [...asks, 'initialize', 'showBanner'] : [])
      assert.equal(app.slot(), banner)
    })
  }

  for (const at of ['requestConsentInfo', 'showConsentForm'] as const) {
    test(`${platform}: stopped at ${at} and started again, both starts share one question and one banner comes (#558)`, async (t) => {
      const app = await install(t, platform)
      const held = hold(at)
      void app.startBannerAds()
      await app.wait(0)
      void app.stopBannerAds()
      void app.startBannerAds()
      await app.wait(5_000)
      held.release()
      await app.wait(3_000)
      const asked = app.asked()
      for (const name of ['requestConsentInfo', 'showConsentForm', 'initialize', 'showBanner']) assert.equal(asked.filter((call) => call === name).length, 1, name)
      assert.equal(phone.listeners.size, 3)
    })
  }

  test(`${platform}, criterion 6: the next check after a failed one shows the form and the banner (#558)`, async (t) => {
    const app = await install(t, platform)
    hold('requestConsentInfo').fail()
    void app.updateAdConsent()
    await app.wait(1_000)
    app.asked()
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['requestConsentInfo', 'showConsentForm', ...asks, 'initialize', 'showBanner'])
  })

  test(`${platform}, criterion 8: an answer after the time limit still brings the row, and no ad (#558)`, async (t) => {
    const app = await install(t, platform)
    const held = hold('requestConsentInfo')
    void app.startBannerAds()
    await app.wait(13_000)
    assert.equal(app.adPrivacyChoicesRequired(), false)
    held.release()
    await app.wait(3_000)
    assert.equal(app.adPrivacyChoicesRequired(), true)
    assert.deepEqual([app.asked(), app.slot()], [['requestConsentInfo'], false])
  })

  test(`${platform}, criteria 9 and 11: repeat taps open one form, and closing it starts a free account's banner again (#558)`, async (t) => {
    const app = await install(t, platform)
    void app.startBannerAds()
    await app.wait(3_000)
    app.say('size', { height: 62 })
    app.asked()
    const form = hold('showPrivacyOptionsForm')
    void app.reviewAdPrivacyChoices()
    void app.reviewAdPrivacyChoices()
    await app.wait(60_000)
    void app.reviewAdPrivacyChoices()
    // Nothing is asked for behind it, even when the banner should move.
    phone.bottom += 20
    await refresh(app)
    assert.deepEqual(app.asked(), ['showPrivacyOptionsForm', 'removeBanner'])
    form.release()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['removeBanner', 'initialize', 'showBanner'])
    assert.deepEqual([phone.listeners.size, app.toasts], [3, []])
    // It can be opened again.
    void app.reviewAdPrivacyChoices()
    await app.wait(3_000)
    assert.equal(app.asked()[0], 'showPrivacyOptionsForm')
  })

  test(`${platform}, criterion 11: a choice that no longer allows ads takes the banner away (#558)`, async (t) => {
    const app = await install(t, platform)
    phone.privacyAnswer = BLOCKED
    void app.startBannerAds()
    await app.wait(3_000)
    app.say('size', { height: 62 })
    app.asked()
    void app.reviewAdPrivacyChoices()
    await app.wait(3_000)
    assert.deepEqual([app.asked(), app.slot()], [['showPrivacyOptionsForm', 'removeBanner'], false])
  })

  test(`${platform}, criterion 11: Pro, or ads stopped while the form is open, gets the form and no banner (#558)`, async (t) => {
    const app = await install(t, platform)
    void app.updateAdConsent()
    await app.stopBannerAds()
    app.asked()
    void app.reviewAdPrivacyChoices()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['showPrivacyOptionsForm'])

    void app.startBannerAds()
    await app.wait(3_000)
    const form = hold('showPrivacyOptionsForm')
    void app.reviewAdPrivacyChoices()
    await app.wait(0)
    await app.stopBannerAds()
    app.asked()
    form.release()
    await app.wait(3_000)
    assert.deepEqual([app.asked(), app.slot()], [[], false])
  })

  for (const [name, online, words] of [
    ['offline', false, 'Connect to the internet to do this.'],
    ['any other failure', true, "Couldn't open privacy choices. Try again."],
  ] as const) {
    test(`${platform}, criterion 10: ${name} says so, keeps the row and the banner, and can be tried again (#558)`, async (t) => {
      const app = await install(t, platform)
      void app.startBannerAds()
      await app.wait(3_000)
      app.say('size', { height: 62 })
      app.asked()
      setOnline(online)
      hold('showPrivacyOptionsForm').fail('Form failed')
      void app.reviewAdPrivacyChoices()
      await app.wait(1_000)
      assert.deepEqual([app.toasts, app.adPrivacyChoicesRequired(), app.slot()], [[words], true, true])
      assert.deepEqual(app.asked(), ['showPrivacyOptionsForm'])
      setOnline(true)
      void app.reviewAdPrivacyChoices()
      await app.wait(3_000)
      assert.deepEqual([app.toasts.length, app.asked()[0]], [1, 'showPrivacyOptionsForm'])
    })
  }

  test(`${platform}, criterion 10: a banner held back while the form was loading comes back when it fails (#558)`, async (t) => {
    const app = await install(t, platform)
    void app.startBannerAds()
    await app.wait(3_000)
    app.say('size', { height: 62 })
    const form = hold('showPrivacyOptionsForm')
    void app.reviewAdPrivacyChoices()
    phone.bottom += 20
    await refresh(app)
    app.asked()
    form.fail('Form failed')
    await app.wait(3_000)
    assert.deepEqual([app.asked(), app.slot()], [['removeBanner', 'showBanner'], true])
  })

  test(`${platform}, criterion 2: a test-ad build asks for consent too, from the test location (#558)`, async (t) => {
    const app = await install(t, platform, testAds)
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['requestConsentInfo', 'showConsentForm', ...asks, 'initialize', 'showBanner'])
    assert.deepEqual(phone.checkOptions, [{ debugGeography: 1, testDeviceIdentifiers: ['ABC', 'DEF'] }])
  })

  test(`${platform}, criterion 2: a build with real ad units ignores the test location (#558)`, async (t) => {
    const app = await install(t, platform)
    void app.updateAdConsent()
    await app.wait(0)
    assert.deepEqual(phone.checkOptions, [{}])
  })
}

for (const [name, consent, asked] of [
  ['GDPR applies and Purpose 1 was refused', REFUSED, false],
  ['GDPR applies and Purpose 1 is unknown', { ...OBTAINED, purposeConsents: '' }, false],
  ['only Purpose 1 was allowed', { ...OBTAINED, purposeConsents: '1000000000' }, true],
  ['GDPR does not apply', NOT_REQUIRED, true],
  ['GDPR does not apply any more', { ...NOT_REQUIRED, purposeConsents: '0000000000' }, true],
] as const) {
  test(`criterion 12: Apple's tracking prompt ${asked ? 'shows' : 'does not show'} when ${name} (#558)`, async (t) => {
    const app = await install(t)
    phone.consent = consent
    void app.startBannerAds()
    await app.wait(3_000)
    assert.deepEqual(app.asked(), ['requestConsentInfo', ...(asked ? FULL_START.slice(2, 5) : []), 'initialize', 'showBanner'])
  })
}

test("criterion 12: consenting later, through the row, brings Apple's prompt (#558)", async (t) => {
  const app = await install(t)
  phone.formAnswer = REFUSED
  phone.privacyAnswer = OBTAINED
  void app.startBannerAds()
  await app.wait(3_000)
  assert.ok(!app.asked().includes('requestTrackingAuthorization'))
  void app.reviewAdPrivacyChoices()
  await app.wait(3_000)
  assert.deepEqual(app.asked(), ['showPrivacyOptionsForm', 'removeBanner', ...FULL_START.slice(2)])
})

test('criteria 1 and 2: every launch checks consent, and nothing resets it (#558)', () => {
  assert.match(read('src/main.tsx'), /^void updateAdConsent\(\)$/m)
  const files = readdirSync(new URL('../src/', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))
  assert.deepEqual(files.filter((name) => read(`src/${name}`).includes('resetConsentInfo')), [])
  // One place asks for an ad, right after reading whether it may.
  assert.deepEqual(files.filter((name) => read(`src/${name}`).includes('AdMob.showBanner(')), ['lib/bannerAds.ts'])
  assert.equal(read('src/lib/bannerAds.ts').split('AdMob.showBanner(').length, 2)
})

const PLUGIN = new URL('../node_modules/@capacitor-community/admob/', import.meta.url).pathname
const PATCHED = ['ios/Sources/AdMobPlugin/AdMobPlugin.swift', 'ios/Sources/AdMobPlugin/Consent/ConsentExecutor.swift', 'android/src/main/java/com/getcapacitor/community/admob/AdMob.java', 'android/src/main/java/com/getcapacitor/community/admob/consent/AdConsentExecutor.java']

test('the installed plugin has getConsentState once per file, patching again changes nothing, and a changed plugin stops the build (#558)', () => {
  const copy = mkdtempSync(join(tmpdir(), 'decanti-admob-'))
  try {
    for (const file of PATCHED) cpSync(join(PLUGIN, file), join(copy, file), { recursive: true })
    const texts = () => PATCHED.map((file) => readFileSync(join(copy, file), 'utf8'))
    const before = texts()
    for (const text of before) assert.equal(text.match(/(func|void) getConsentState\(/g)?.length, 1)
    assert.match(before[0], /CAPPluginMethod\(name: "getConsentState"/)
    assert.match(before[2], /@PluginMethod\n    public void getConsentState\(/)
    patchConsentState(copy)
    assert.deepEqual(texts(), before)
    for (const [i, file] of PATCHED.entries()) {
      writeFileSync(join(copy, file), 'something else')
      assert.throws(() => patchConsentState(copy), /getConsentState can't be added/, file)
      writeFileSync(join(copy, file), before[i])
    }
    rmSync(join(copy, PATCHED[1]))
    assert.throws(() => patchConsentState(copy))
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
  // Every app build runs it: on install, and again before the iOS sync.
  assert.match(JSON.parse(read('package.json')).scripts.postinstall, /patch-admob-ios-banner-z\.mjs/)
  assert.match(read('scripts/patch-admob-ios-banner-z.mjs'), /^patchConsentState\(/m)
})
