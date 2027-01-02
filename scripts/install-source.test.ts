// Where an install came from (#538): what Apple's and Google's answers become, what a
// phone keeps, what the person in PostHog ends up with, and that `signed_up` waits for none of it.
// Apple's records are the examples in its AdServices documentation. A real token and a
// real Play referrer need a phone: docs/team/native-checks/waiting/.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after, beforeEach } from 'node:test'
import { createServer } from 'vite'

type Call = [string, ...unknown[]]
const world = {
  platform: 'ios' as string,
  posthog: [] as Call[],
  native: {} as Record<string, () => Promise<unknown>>,
  apple: (async () => ({ status: 200, data: { attribution: false } })) as () => Promise<unknown>,
  posts: [] as { url: string; headers: Record<string, string>; data: string }[],
}
Object.assign(globalThis, { installWorld: world })

const stubs: Record<string, string> = {
  '@capacitor/core': `
    const w = globalThis.installWorld
    export const Capacitor = { isPluginAvailable: () => true }
    export const CapacitorHttp = { post: (options) => { w.posts.push(options); return w.apple() } }
    export const registerPlugin = () => new Proxy({}, { get: (_, name) => () => w.native[name]() })`,
  './platform': 'export const nativePlatform = () => globalThis.installWorld.platform; export const isNativeApp = () => false',
  'posthog-js': `export default new Proxy({}, { get: (_, name) => (...args) => void globalThis.installWorld.posthog.push([name, ...args]) })`,
}
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  ssr: { noExternal: ['@capacitor/core', 'posthog-js'] },
  define: { 'import.meta.env.VITE_POSTHOG_KEY': '"phc_fake"' },
  plugins: [{
    name: 'fake-phone',
    enforce: 'pre',
    resolveId: (id) => (Object.hasOwn(stubs, id) ? `\0stub:${id}` : null),
    load: (id) => (id.startsWith('\0stub:') ? stubs[id.slice(6)] : null),
  }],
})
after(() => vite.close())

type Install = typeof import('../src/lib/installSource.ts')
type Analytics = typeof import('../src/lib/analytics.ts')
const pure = (await vite.ssrLoadModule('/src/lib/installSource.ts')) as Install

let phone = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => phone.get(key) ?? null,
    setItem: (key: string, value: string) => void phone.set(key, value),
    removeItem: (key: string) => void phone.delete(key),
  },
})

const UNKNOWN = { install_source: 'organic_or_unknown' }
const APPLE_TAP = {
  attribution: true, orgId: 40669820, campaignId: 542370539, conversionType: 'Download', clickDate: '2024-10-08T17:17Z',
  claimType: 'Click', adGroupId: 542317095, countryOrRegion: 'US', keywordId: 87675432, adId: 542317136,
  supplyPlacement: 'APPSTORE_SEARCH_RESULTS',
}
/** What is recorded: all four properties, so no other install can fill one in. */
const whole = (install: object) => ({ install_campaign: 'none', install_ad_group: 'none', install_keyword: 'none', ...install })
const FROM_AD = { install_source: 'apple_search_ads', install_campaign: '542370539', install_ad_group: '542317095', install_keyword: '87675432' }

beforeEach(() => {
  phone = new Map()
  Object.assign(world, {
    platform: 'ios', posthog: [], posts: [],
    native: { attributionToken: async () => ({ token: 'tok+/=' }) },
    apple: async () => ({ status: 200, data: APPLE_TAP }),
  })
})

test('Apple\'s record: source, campaign, ad group and keyword, and nothing else in it', () => {
  assert.deepEqual(pure.fromAppleRecord(APPLE_TAP), FROM_AD)
  assert.deepEqual(pure.fromAppleRecord(JSON.stringify(APPLE_TAP)), FROM_AD)
  const { keywordId: _, ...searchMatch } = APPLE_TAP
  assert.equal('install_keyword' in pure.fromAppleRecord(searchMatch)!, false)
})

test('no ad is organic_or_unknown, Apple\'s test record is never counted as an ad, and nonsense is no answer', () => {
  assert.deepEqual(pure.fromAppleRecord({ attribution: false }), UNKNOWN)
  assert.equal(pure.fromAppleRecord({ ...APPLE_TAP, campaignId: 1234567890 })?.install_source, 'apple_ads_test')
  for (const body of [null, '', '<html>', {}, 5]) assert.equal(pure.fromAppleRecord(body), null)
})

test('the Play referrer: links by campaign name, Google ads by their click id, the rest unknown', () => {
  const cases: [string, unknown][] = [
    ['utm_source=google-play&utm_medium=organic', UNKNOWN],
    ['utm_source=google-play', UNKNOWN],
    ['utm_source=(not%20set)&utm_medium=(not%20set)', UNKNOWN],
    ['', UNKNOWN],
    ['utm_source=instagram&utm_medium=social&utm_campaign=instagram_bio', { install_source: 'campaign_link', install_campaign: 'instagram_bio' }],
    // Still encoded as a whole, as it stands in the link.
    ['utm_source%3Dqr%26utm_campaign%3Dqr_tasting', { install_source: 'campaign_link', install_campaign: 'qr_tasting' }],
    ['gclid%3DEAIaIQ%26utm_term%3Dwine%2520app', { install_source: 'google_ads', install_keyword: 'wine app' }],
    ['utm_source%3Dqr%', UNKNOWN],
    // Organic is no link of ours, whatever source it names.
    ['utm_source=google&utm_medium=organic', UNKNOWN],
    ['utm_source=google&utm_medium=Organic&utm_campaign=search', UNKNOWN],
    ['utm_source=newsletter', { install_source: 'campaign_link', install_campaign: 'newsletter' }],
    ['gclid=EAIaIQ&utm_campaign=launch&utm_content=group1&utm_term=wine+app',
      { install_source: 'google_ads', install_campaign: 'launch', install_ad_group: 'group1', install_keyword: 'wine app' }],
    ['gclid=EAIaIQ', { install_source: 'google_ads' }],
    // Anyone can write a link: an address or an essay in it is not passed on.
    ['utm_campaign=sam%40example.com', UNKNOWN],
    [`utm_campaign=${'a'.repeat(41)}`, UNKNOWN],
  ]
  for (const [referrer, expected] of cases) assert.deepEqual(pure.fromPlayReferrer(referrer), expected, referrer)
})

test('Apple is asked up to three times, five seconds apart, while the record isn\'t ready', async () => {
  const run = async (statuses: number[]) => {
    const waits: number[] = []
    let asked = 0
    const found = await pure.lookUpApple(async () => 'tok', async () => ({ status: statuses[asked++], data: APPLE_TAP }), async (ms) => void waits.push(ms))
    return { source: found?.install_source ?? null, asked, waits }
  }
  assert.deepEqual(await run([200]), { source: 'apple_search_ads', asked: 1, waits: [] })
  assert.deepEqual(await run([404, 500, 200]), { source: 'apple_search_ads', asked: 3, waits: [5000, 5000] })
  assert.deepEqual(await run([404, 404, 404, 200]), { source: null, asked: 3, waits: [5000, 5000] })
  assert.deepEqual(await run([400, 200]), { source: null, asked: 1, waits: [] })
})

/** One launch, with the store's answer (null: none). */
function launch(answer: unknown) {
  let lookUps = 0
  const source = pure.createInstallSource({
    isApp: () => true,
    lookUp: async () => {
      lookUps++
      if (answer instanceof Error) throw answer
      return answer as never
    },
  })
  return { ...source, lookUps: () => lookUps }
}

test('an answer is read once per install and kept', async () => {
  const first = launch(FROM_AD)
  await Promise.all([first.ready(), first.ready()])
  assert.equal(first.lookUps(), 1)
  assert.deepEqual(first.personUpdate('a'), { setOnce: FROM_AD })
  const second = launch(UNKNOWN)
  await second.ready()
  assert.equal(second.lookUps(), 0)
  assert.deepEqual(second.personUpdate('a'), { setOnce: FROM_AD })
})

test('no answer: only the account that signed up here is told "unknown", and only its record is written over later', async () => {
  const offline = launch(new Error('offline'))
  await offline.ready()
  offline.markFirstInstall('a')
  assert.deepEqual(offline.personUpdate('a'), { set: whole(UNKNOWN) })
  assert.equal(offline.personUpdate('b'), null)
  const online = launch(FROM_AD)
  await online.ready()
  assert.deepEqual(online.personUpdate('a'), { set: FROM_AD })
  assert.deepEqual(online.personUpdate('b'), { setOnce: FROM_AD })
})

test('after ten launches without an answer it stops asking, and says unknown', async () => {
  let asked = 0
  for (let n = 1; n <= 12; n++) {
    const run = launch(null)
    await run.ready()
    asked += run.lookUps()
    assert.deepEqual(run.personUpdate('a'), n < pure.MAX_LAUNCHES ? null : { setOnce: whole(UNKNOWN) })
  }
  assert.equal(asked, pure.MAX_LAUNCHES)
})

// The app's own path, from identifyUser to PostHog.

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
async function openApp(): Promise<Analytics> {
  vite.moduleGraph.invalidateAll()
  return (await vite.ssrLoadModule('/src/lib/analytics.ts')) as Analytics
}
/** What reached PostHog about people and accounts, in order. */
const sent = () => {
  let last = ''
  return world.posthog.flatMap(([name, ...args]): Call[] => {
    if (name === 'setPersonProperties') {
      // posthog-js drops an update that repeats the last one.
      const repeat = JSON.stringify(args) === last
      last = JSON.stringify(args)
      return repeat ? [] : [['person', ...args]]
    }
    return name === 'identify' ? [['identify', args[0]]]
      : name === 'capture' && args[0] !== 'app_opened' ? [['event', args[0]]] : []
  })
}

test('iPhone: Apple\'s token goes to Apple as plain text, and the source is on the person before signed_up', async () => {
  const analytics = await openApp()
  analytics.initAnalytics()
  await settle()
  analytics.identifyUser('u1', { method: 'email', claimSignup: async () => true })
  await settle()
  assert.deepEqual(sent(), [['identify', 'u1'], ['person', FROM_AD], ['event', 'signed_up']])
  assert.equal(world.posts.length, 1)
  const [{ url, headers, data }] = world.posts
  assert.deepEqual({ url, headers, data }, { url: 'https://api-adservices.apple.com/api/v1/', headers: { 'Content-Type': 'text/plain' }, data: 'tok+/=' })
})

test('Android: the referrer is recorded the same way, with nothing sent to Apple', async () => {
  world.platform = 'android'
  world.native = { installReferrer: async () => ({ referrer: 'utm_source=qr&utm_campaign=qr_tasting' }) }
  const analytics = await openApp()
  analytics.initAnalytics()
  await settle()
  analytics.identifyUser('u1', { claimSignup: async () => true })
  await settle()
  assert.deepEqual(sent(), [['identify', 'u1'], ['person', whole({ install_source: 'campaign_link', install_campaign: 'qr_tasting' })], ['event', 'signed_up']])
  assert.deepEqual(world.posts, [])
})

test('signed_up is sent at once, in order and with its invite, while the store has not answered', async () => {
  const token = Promise.withResolvers<unknown>()
  world.native = { attributionToken: () => token.promise }
  const analytics = await openApp()
  analytics.initAnalytics()
  analytics.identifyUser('u1', { method: 'google', referred: true, claimSignup: async () => true })
  await settle()
  analytics.track({ name: 'how_was_it_opened', props: {} })
  const early: Call[] = [['identify', 'u1'], ['person', whole(UNKNOWN)], ['event', 'signed_up'], ['event', 'how_was_it_opened']]
  assert.deepEqual(sent(), early)
  assert.deepEqual(world.posthog.find((call) => call[1] === 'signed_up')?.[2], { method: 'google', referred: true })
  token.resolve({ token: 'tok' })
  await settle()
  assert.deepEqual(sent(), [...early, ['person', FROM_AD]], 'the answer lands on the person when it comes')
})

test('an answer that comes after a sign-out goes to nobody but the account open now', async () => {
  const token = Promise.withResolvers<unknown>()
  world.native = { attributionToken: () => token.promise }
  const analytics = await openApp()
  analytics.identifyUser('u1', { claimSignup: async () => true })
  await settle()
  analytics.resetAnalyticsUser()
  analytics.identifyUser('u2', { claimSignup: async () => false })
  await settle()
  token.resolve({ token: 'tok' })
  await settle()
  assert.deepEqual(sent(), [
    ['identify', 'u1'], ['person', whole(UNKNOWN)], ['event', 'signed_up'],
    ['identify', 'u2'], ['event', 'signed_in'], ['person', undefined, FROM_AD],
  ])
})

test('while the sign-up claim is undecided, nothing is recorded that another phone could contradict', async () => {
  const analytics = await openApp()
  analytics.identifyUser('u1', { claimSignup: async () => Promise.reject(new Error('offline')) })
  await settle()
  // A busy machine can take longer than that to send the first event.
  for (let waits = 0; !sent().length && waits < 250; waits++) await settle()
  assert.deepEqual(sent(), [['identify', 'u1']])
})

test('signing out or deleting the account leaves no account id behind, and keeps the answer', async () => {
  for (const leave of ['signOut', 'delete'] as const) {
    phone = new Map()
    const analytics = await openApp()
    const { clearLocalAccountData } = await vite.ssrLoadModule('/src/lib/clearLocalAccount.ts')
    analytics.identifyUser('u1', { claimSignup: async () => true })
    await settle()
    const kept = () => phone.get('decanti.installSource.v1') ?? ''
    assert.match(kept(), /u1/)
    if (leave === 'signOut') analytics.resetAnalyticsUser()
    else clearLocalAccountData('u1')
    assert.deepEqual(JSON.parse(kept()), { launches: 1, answer: FROM_AD }, leave)
  }
})

// One account over several installs. PostHog applies `$set` and `$set_once` to each
// property on its own, so the person is worked out here by that rule.

const AD_B = { ...APPLE_TAP, campaignId: 2, adGroupId: 22, keywordId: 222 }
const FROM_AD_B = { install_source: 'apple_search_ads', install_campaign: '2', install_ad_group: '22', install_keyword: '222' }
const { keywordId: _keyword, ...SEARCH_MATCH } = APPLE_TAP
const NO_AD = { attribution: false }
/** No answer this launch. */
const NONE = null

type Launch = { on: string; apple: unknown }
async function personAfter(launches: Launch[]) {
  const phones = new Map<string, Map<string, string>>()
  const person: Record<string, unknown> = {}
  const seen: unknown[] = []
  let claimed = false
  for (const { on, apple } of launches) {
    phone = phones.get(on) ?? new Map()
    phones.set(on, phone)
    world.posthog = []
    world.apple = async () => (apple ? { status: 200, data: apple } : { status: 400, data: '' })
    const analytics = await openApp()
    analytics.initAnalytics()
    analytics.identifyUser('u1', { claimSignup: async () => !claimed && (claimed = true) })
    await settle()
    for (const [name, set, once] of world.posthog) {
      if (name !== 'setPersonProperties') continue
      Object.assign(person, set)
      for (const [key, value] of Object.entries(once ?? {})) if (!(key in person)) person[key] = value
      seen.push({ ...person })
    }
  }
  return { person, seen }
}

test('however many installs an account has, its four properties describe the first one', async () => {
  const A = whole({ install_source: 'apple_search_ads', install_campaign: '542370539', install_ad_group: '542317095' })
  const cases: [string, Launch[], unknown][] = [
    ['no ad, then a second phone from ad B', [{ on: 'one', apple: NO_AD }, { on: 'two', apple: AD_B }], whole(UNKNOWN)],
    ['ad A without a keyword, then a second phone from ad B', [{ on: 'one', apple: SEARCH_MATCH }, { on: 'two', apple: AD_B }], A],
    ['ad A, then a second phone with no answer at first, then ad B',
      [{ on: 'one', apple: SEARCH_MATCH }, { on: 'two', apple: NONE }, { on: 'two', apple: AD_B }], A],
    // A reinstall is a phone with nothing stored: the same as a second one.
    ['ad A, then a reinstall from ad B', [{ on: 'one', apple: SEARCH_MATCH }, { on: 'one, reinstalled', apple: AD_B }], A],
    ['no answer at first, then ad B', [{ on: 'one', apple: NONE }, { on: 'one', apple: AD_B }], FROM_AD_B],
    ['no answer at first, a second phone from ad B, then the first phone\'s own answer',
      [{ on: 'one', apple: NONE }, { on: 'two', apple: AD_B }, { on: 'one', apple: SEARCH_MATCH }], A],
    ['no answer at first, then a second phone from ad B', [{ on: 'one', apple: NONE }, { on: 'two', apple: AD_B }], whole(UNKNOWN)],
  ]
  const installs = [whole(UNKNOWN), A, FROM_AD_B].map((install) => JSON.stringify(Object.entries(install).sort()))
  for (const [name, launches, expected] of cases) {
    const { person, seen } = await personAfter(launches)
    assert.deepEqual(person, expected, name)
    for (const state of seen) assert.ok(installs.includes(JSON.stringify(Object.entries(state as object).sort())), `${name}: a mix`)
  }
})

test('usage sharing turned off: the phone asks nobody and records nothing', async () => {
  phone.set('decanti.analyticsOptOut', '1')
  world.native = { attributionToken: () => assert.fail('asked for a token') }
  const analytics = await openApp()
  analytics.initAnalytics()
  analytics.identifyUser('u1', { claimSignup: async () => true })
  await settle()
  assert.deepEqual([world.posthog, world.posts, phone.has('decanti.installSource.v1')], [[], [], false])
})

test('the website is not an install, so it claims no source that would stop a later one', async () => {
  world.platform = 'web'
  const analytics = await openApp()
  analytics.identifyUser('u1', { claimSignup: async () => true })
  await settle()
  assert.deepEqual(sent(), [['identify', 'u1'], ['event', 'signed_up']])
})

test('the native halves answer to the names the app calls, and neither asks for tracking', () => {
  const swift = readFileSync('ios/App/App/DecantiBridgeViewController.swift', 'utf8')
  const java = readFileSync('android/app/src/main/java/com/northline/decanti/DecantiInstallSourcePlugin.java', 'utf8')
  const main = readFileSync('android/app/src/main/java/com/northline/decanti/MainActivity.java', 'utf8')
  assert.match(swift, /jsName = "DecantiInstallSource"/)
  assert.match(swift, /CAPPluginMethod\(name: "attributionToken"/)
  assert.match(swift, /registerPluginInstance\(DecantiInstallSourcePlugin\(\)\)/)
  assert.match(java, /@CapacitorPlugin\(name = "DecantiInstallSource"\)/)
  assert.match(java, /public void installReferrer\(PluginCall call\)/)
  assert.ok(main.indexOf('registerPlugin(DecantiInstallSourcePlugin.class)') < main.indexOf('super.onCreate('))
  assert.match(readFileSync('android/app/build.gradle', 'utf8'), /com\.android\.installreferrer:installreferrer/)
  const app = readFileSync('src/lib/installSource.ts', 'utf8')
  for (const code of [swift, java, app]) assert.doesNotMatch(code, /ATTrackingManager|AdvertisingId|requestTracking/i)
})
