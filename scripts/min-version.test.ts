import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const web = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { APP_VERSION_URL, createUpdateCheck, startUpdateCheck, updateVerdict } = (await web.ssrLoadModule('/src/lib/minVersion.ts')) as typeof import('../src/lib/minVersion.ts')
test.after(() => web.close())

const file = (ios: unknown, android: unknown = { minBuild: 0 }) => JSON.stringify({ ios, android })

test('a build below the minimum, or equal to the test build, is blocked; any other opens (#454)', () => {
  const cases: [unknown, string, string][] = [
    [{ minBuild: 40 }, '39', 'blocked'],
    [{ minBuild: 40 }, '40', 'ok'],
    [{ minBuild: 40 }, '41', 'ok'],
    // Numbers, not text: "9" is below 10 and "100" is above 40.
    [{ minBuild: 10 }, '9', 'blocked'],
    [{ minBuild: 40 }, '100', 'ok'],
    [{ minBuild: 0 }, '0', 'ok'],
    [{ minBuild: 0 }, '1', 'ok'],
    [{ minBuild: 0, testBuild: 41 }, '41', 'blocked'],
    [{ minBuild: 0, testBuild: 41 }, '40', 'ok'],
    [{ minBuild: 0, testBuild: 41 }, '42', 'ok'],
    [{ minBuild: 40, testBuild: 41 }, '39', 'blocked'],
  ]
  for (const [entry, build, verdict] of cases) assert.equal(updateVerdict(file(entry), 'ios', build), verdict, `${JSON.stringify(entry)} ${build}`)
})

test('one platform does not affect the other (#454)', () => {
  const text = file({ minBuild: 40, testBuild: 60 }, { minBuild: 5 })
  assert.deepEqual([updateVerdict(text, 'ios', '20'), updateVerdict(text, 'android', '20')], ['blocked', 'ok'])
  assert.equal(updateVerdict(text, 'android', '60'), 'ok')
  assert.equal(updateVerdict(text, 'android', '4'), 'blocked')
  // A broken entry for the other platform doesn't matter either.
  assert.equal(updateVerdict(file({ minBuild: 40 }, 'x'), 'ios', '39'), 'blocked')
})

test('a file or a build number that cannot be read decides nothing (#454)', () => {
  for (const text of ['', 'null', '5', '[]', '{}', '<!doctype html><title>404</title>', '{"ios":', '{"android":{"minBuild":99}}', file(null), file(99), file({}),
    ...['99', 1.5, -1, null, true, [99], 1e300].map((minBuild) => file({ minBuild }))]) {
    assert.equal(updateVerdict(text, 'ios', '1'), 'unknown', text)
  }
  // A test build doesn't count without a minimum.
  assert.equal(updateVerdict(file({ testBuild: 1 }), 'ios', '1'), 'unknown')
  for (const build of ['', ' ', '1.0', '1a', '-1', '1e1', '0x1', '1\n', '9'.repeat(30), 1, null, undefined]) {
    assert.equal(updateVerdict(file({ minBuild: 99 }), 'ios', build), 'unknown', JSON.stringify(build))
  }
})

test('a bad test build is ignored and the minimum still counts (#454)', () => {
  for (const testBuild of ['41', 41.5, null, [41], { build: 41 }]) {
    assert.equal(updateVerdict(file({ minBuild: 40, testBuild }), 'ios', '41'), 'ok')
    assert.equal(updateVerdict(file({ minBuild: 40, testBuild }), 'ios', '39'), 'blocked')
  }
})

type Answer = () => Response | Promise<Response>
const BLOCKS: Answer = () => new Response(file({ minBuild: 40 }))
const ALLOWS: Answer = () => new Response(file({ minBuild: 0 }))
const FAILURES: Record<string, Answer> = {
  'offline or a request error': () => Promise.reject(new TypeError('Failed to fetch')),
  '404 before the file is deployed': () => new Response(file({ minBuild: 40 }), { status: 404 }),
  '500': () => new Response(file({ minBuild: 40 }), { status: 500 }),
  'another 2xx': () => new Response(file({ minBuild: 40 }), { status: 203 }),
  'not JSON': () => new Response('<html>Sign in to this Wi-Fi</html>'),
  'no entry for this platform': () => new Response('{"android":{"minBuild":40}}'),
  'a body that breaks off': () => new Response(new ReadableStream({ start: (stream) => stream.error(new Error('lost')) })),
}

function setUp(first: Answer, readBuild: () => Promise<unknown> = async () => '39') {
  let answer = first
  const asked: [string, RequestInit][] = []
  const check = createUpdateCheck({
    platform: 'ios',
    readBuild,
    timeoutMs: 30,
    request: (async (url: string, init: RequestInit) => {
      asked.push([url, init])
      return answer()
    }) as typeof fetch,
  })
  return { check, asked, answerWith: (next: Answer) => void (answer = next) }
}

test('it asks our site for the file, past any copy on the phone (#454)', async () => {
  const { check, asked } = setUp(BLOCKS)
  let told = 0
  check.subscribe(() => told++)
  assert.equal(check.required(), false)
  await check.check()
  await check.check()
  assert.deepEqual([check.required(), told], [true, 1])
  assert.equal(asked[0][0], 'https://decantiwine.com/app-version.json')
  assert.equal(asked[0][0], APP_VERSION_URL)
  assert.equal(asked[0][1].cache, 'no-store')
})

for (const [name, fails] of Object.entries(FAILURES)) {
  test(`${name}: the app opens, and a screen already up stays (#454)`, async () => {
    const { check, answerWith } = setUp(fails)
    await check.check()
    assert.equal(check.required(), false)
    answerWith(BLOCKS)
    await check.check()
    assert.equal(check.required(), true)
    answerWith(fails)
    await check.check()
    assert.equal(check.required(), true)
    answerWith(ALLOWS)
    await check.check()
    assert.equal(check.required(), false)
  })
}

test('a build number the phone cannot give opens the app (#454)', async () => {
  for (const readBuild of [() => Promise.reject(new Error('No app info')), async () => undefined, async () => '1.0']) {
    const { check } = setUp(BLOCKS, readBuild)
    await check.check()
    assert.equal(check.required(), false)
  }
})

test('an answer that takes too long is dropped, even if it comes later (#454)', async () => {
  const slow = (): Promise<Response> => new Promise((resolve) => setTimeout(() => resolve(new Response(file({ minBuild: 40 }))), 80))
  const { check } = setUp(slow)
  await check.check()
  assert.equal(check.required(), false)
  // So is one whose first bytes came in time.
  const stalled = setUp(() => new Response(new ReadableStream({ start: (stream) => void setTimeout(() => { stream.enqueue(new TextEncoder().encode(file({ minBuild: 40 }))); stream.close() }, 80) })))
  await stalled.check.check()
  assert.equal(stalled.check.required(), false)
})

test('an older check cannot overrule a newer one (#454)', async () => {
  const { check, answerWith } = setUp(() => new Promise((resolve) => setTimeout(() => resolve(new Response(file({ minBuild: 40 }))), 15)))
  const old = check.check()
  await new Promise((resolve) => setTimeout(resolve, 2))
  answerWith(ALLOWS)
  await check.check()
  await old
  assert.equal(check.required(), false)
})

test('the web never checks (#454)', async () => {
  // No window here: a check that got as far as listening would throw, and one that asked would be seen.
  const real = globalThis.fetch
  let asked = 0
  globalThis.fetch = (async () => (asked++, new Response('{}'))) as typeof fetch
  try {
    assert.equal(startUpdateCheck(), false)
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(asked, 0)
  } finally {
    globalThis.fetch = real
  }
})

test('nor does a screenshot build, even on a phone (#454)', async () => {
  process.env.VITE_SCREENSHOT_MODE = '1'
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error',
    plugins: [{ name: 'phone', enforce: 'pre', resolveId: (id) => (id.endsWith('/platform') ? '\0phone' : null), load: (id) => (id === '\0phone' ? "export const isNativeApp = () => true; export const nativePlatform = () => 'ios'" : null) }],
  })
  try {
    const lib = await server.ssrLoadModule('/src/lib/minVersion.ts')
    assert.equal(lib.startUpdateCheck(), false)
  } finally {
    delete process.env.VITE_SCREENSHOT_MODE
    await server.close()
  }
})

test('hiding the iPhone tab bar wins over a sync still on its way (#454)', async () => {
  const fakes: Record<string, string> = {
    '@capacitor/core': "export const Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true }",
    '@capawesome/capacitor-tab-bar': 'export const TabBar = globalThis.fakeTabBar',
    './bannerAds': 'export const refreshBannerMargin = async () => {}',
  }
  const calls: string[] = []
  /** Holds back the answer to one call, as a busy phone does. */
  let hold: { name: string; wait: Promise<void> } | null = null
  const call = (name: string) => async () => {
    calls.push(name)
    if (hold?.name === name) await hold.wait
  }
  const names = ['addListener', 'setColors', 'setTabs', 'show', 'hide', 'selectTabById']
  const g = globalThis as Record<string, unknown>
  const before = { document: g.document, window: g.window }
  const classes = new Set<string>()
  g.fakeTabBar = Object.fromEntries(names.map((name) => [name, call(name)]))
  g.document = { documentElement: { dataset: {}, classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) } } }
  g.window = { setTimeout: () => 0 }
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error',
    ssr: { noExternal: Object.keys(fakes) },
    plugins: [{ name: 'fakes', enforce: 'pre', resolveId: (id) => (id in fakes ? `\0${id}` : null), load: (id) => (id.startsWith('\0') ? fakes[id.slice(1)] : null) }],
  })
  try {
    const bar = await server.ssrLoadModule('/src/lib/nativeTabBar.ts')
    const sync = () => bar.syncNativeTabBar({ signedIn: true, pro: false, selected: 'cellar' })
    /** Whether the phone shows the bar: the last of show and hide it was sent. */
    const showing = () => calls.filter((name) => name === 'show' || name === 'hide').at(-1) === 'show'
    for (const name of ['addListener', 'setColors', 'setTabs', 'show']) {
      let release = () => {}
      hold = { name, wait: new Promise((resolve) => (release = resolve)) }
      const syncing = sync()
      await new Promise((resolve) => setTimeout(resolve, 1))
      await bar.hideNativeTabBar()
      release()
      await syncing
      assert.deepEqual([showing(), classes.size], [false, 0], `hidden during ${name}`)
      hold = null
      await sync()
      assert.deepEqual([showing(), classes.size], [true, 1], `shown again after ${name}`)
      await bar.hideNativeTabBar()
    }
  } finally {
    await server.close()
    Object.assign(g, before)
    delete g.fakeTabBar
  }
})
