import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { after, test } from 'node:test'
import { createWorker } from 'tesseract.js'
import sharp from 'sharp'
import { createServer } from 'vite'
import { matchMenu } from '../src/menuMatch.ts'
import { SCANNED_MENU, scanProblems } from '../src/screenshot/scannedMenu.ts'

// The simulator's `first-run` and `menu-scan` flows (#519): what a launch starts
// with, and the picture the scan reads.

const WINES = 'decanti.wines.v1'
const RANKING = 'decanti.ranking-preference'

const stored = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
  key: (i: number) => [...stored.keys()][i] ?? null,
  clear: () => stored.clear(),
  get length() { return stored.size },
} as Storage

const servers: { close(): Promise<void> }[] = []
after(() => Promise.all(servers.map((server) => server.close())))

/** Runs a launch on the start screen `start`, with what is stored: what it logged. */
async function launch(start: string, server_ = ''): Promise<{ lines: string[]; firstRun: boolean }> {
  const server = await createServer({
    configFile: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
    define: { 'import.meta.env.VITE_SCREENSHOT_MODE': '"1"', 'import.meta.env.VITE_SCREENSHOT_START': JSON.stringify(start), 'import.meta.env.VITE_TEST_SERVER': JSON.stringify(server_) },
  })
  servers.push(server)
  const start_ = (await server.ssrLoadModule('/src/screenshot/startCellar.ts')) as typeof import('../src/screenshot/startCellar.ts')
  const lines: string[] = []
  const { log } = console
  console.log = (line: string) => void lines.push(line)
  try {
    await start_.prepareStart()
  } finally {
    console.log = log
  }
  return { lines, firstRun: start_.isFirstRun() }
}

test('first-run seeds and answers nothing; every other start still gets the sample cellar and an answer', async () => {
  stored.clear()
  assert.deepEqual(await launch('first-run'), { lines: ['DECANTI_DATA PASS check=start-empty wines=0'], firstRun: true })
  assert.equal(stored.size, 0)

  for (const start of ['cellar', 'ocr', '']) {
    stored.clear()
    assert.deepEqual(await launch(start), { lines: [], firstRun: false })
    assert.equal((JSON.parse(stored.get(WINES)!) as unknown[]).length, 6, start)
    assert.ok(stored.get(RANKING), start)
  }

  // What those left behind: not a first run, and nothing is wiped to make it one.
  const { lines } = await launch('first-run')
  assert.deepEqual(lines, ['DECANTI_DATA FAIL check=start-empty wines=6: 6 wines are here already; the ranking question is answered already'])
  assert.equal((JSON.parse(stored.get(WINES)!) as unknown[]).length, 6)
})

test('welcome is a first run too, and with a stand-in server no start seeds a wine', async () => {
  stored.clear()
  assert.deepEqual(await launch('welcome'), { lines: ['DECANTI_DATA PASS check=start-empty wines=0'], firstRun: true })
  const { fetch } = globalThis
  globalThis.fetch = () => new Promise(() => {})
  try {
    await launch('cellar', 'http://127.0.0.1:8787')
  } finally {
    globalThis.fetch = fetch
  }
  assert.equal(stored.get(WINES), undefined)
})

test('opened again by a flow with a server, it says who is signed in and what was cut off, and never passes for a first run', async () => {
  const { fetch } = globalThis
  globalThis.fetch = () => new Promise(() => {})
  let drawn = () => {}
  Object.assign(globalThis, { document: { querySelector: () => ({}) }, MutationObserver: class { constructor(run: () => void) { drawn = run } observe() {} disconnect() {} } })
  const token = (seconds: number) => `x.${Buffer.from(JSON.stringify({ sub: 'g', exp: Math.floor(Date.now() / 1000) + seconds })).toString('base64url')}.x`
  const session = (seconds: number) => stored.set('sb-127-auth-token', JSON.stringify({ access_token: token(seconds), refresh_token: 'r', user: { id: 'g', is_anonymous: true } }))
  const server = 'http://127.0.0.1:8787'
  try {
    stored.clear()
    assert.deepEqual((await launch('welcome', server)).lines, ['DECANTI_DATA PASS check=start-empty wines=0'])
    session(600)
    assert.deepEqual(await launch('welcome', server), { lines: ['DECANTI_DATA PASS check=reopened:2:signed-in'], firstRun: true })
    session(-5)
    stored.set('decanti.stand-in-saving', 'Closed Early')
    assert.deepEqual((await launch('welcome', server)).lines, ['DECANTI_DATA PASS check=cut-off:Closed-Early', 'DECANTI_DATA PASS check=reopened:3:expired'])
    stored.delete('sb-127-auth-token')
    assert.deepEqual((await launch('welcome', server)).lines, ['DECANTI_DATA FAIL check=reopened:4: nobody is signed in on this phone'])
    // The welcome screen, however short.
    const lines: string[] = []
    const { log } = console
    console.log = (line: string) => void lines.push(line)
    drawn()
    console.log = log
    assert.deepEqual(lines, ['DECANTI_DATA FAIL check=reopened:4: the welcome screen was shown'])
    // Without a server there is nobody to be signed in, and nothing is counted.
    stored.clear()
    await launch('welcome')
    assert.equal(stored.size, 0)
  } finally {
    globalThis.fetch = fetch
    for (const name of ['document', 'MutationObserver']) Reflect.deleteProperty(globalThis, name)
  }
})

test('welcome-offline: the app believes what the server says of the phone, from before its first screen, and may open again with nobody signed in', async () => {
  const { fetch } = globalThis
  const server = 'http://127.0.0.1:8787'
  let online = false
  let asked = 0
  globalThis.fetch = ((url: string) => (url === `${server}/stand-in/phone` ? (asked++, Promise.resolve(Response.json({ online }))) : new Promise(() => {}))) as typeof fetch
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
  const events: string[] = []
  const waits: (() => void)[] = []
  // The screen is asked for by its name, and only it changes the phone.
  const phone = () => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
  Object.assign(globalThis, { document: { querySelector: () => ({}) }, window: { dispatchEvent: ({ type }: Event) => events.push(type), setTimeout: (run: () => void) => waits.push(run) }, MutationObserver: class { observe() { throw new Error('nobody has to be signed in here') } } })
  try {
    stored.clear()
    phone()
    assert.deepEqual((await launch('welcome-offline', server)).lines, ['DECANTI_PHONE pretends to be offline', 'DECANTI_DATA PASS check=start-empty wines=0'])
    assert.deepEqual([navigator.onLine, events], [false, ['offline']])
    online = true
    waits.pop()!()
    await new Promise((done) => setTimeout(done, 20))
    assert.deepEqual([navigator.onLine, events, waits.length], [true, ['offline', 'online'], 1])

    phone()
    const again = await launch('welcome-offline', server)
    assert.deepEqual(again, { lines: ['DECANTI_DATA PASS check=reopened:2:signed-out'], firstRun: true })

    // Any other start, and this one without a server, leaves the phone alone.
    online = false
    asked = 0
    for (const [start, at] of [['first-run', server], ['cellar', server], ['welcome-offline', '']]) {
      stored.clear()
      phone()
      await launch(start, at)
      assert.equal(navigator.onLine, true, start)
    }
    assert.equal(asked, 0)
  } finally {
    globalThis.fetch = fetch
    Object.defineProperty(globalThis, 'navigator', real)
    for (const name of ['document', 'window', 'MutationObserver']) Reflect.deleteProperty(globalThis, name)
  }
})

test('the results have to name the wines on the menu, each once, and no others', () => {
  assert.deepEqual(scanProblems([...SCANNED_MENU].reverse()), [])
  assert.deepEqual(scanProblems(SCANNED_MENU.slice(1)), [`"${SCANNED_MENU[0]}" is not in the results`])
  assert.deepEqual(scanProblems([...SCANNED_MENU, 'Wine List']), ['"Wine List" is not on the menu'])
  assert.deepEqual(scanProblems([...SCANNED_MENU, SCANNED_MENU[0]]), ['a wine is listed twice'])
  assert.equal(scanProblems([]).length, SCANNED_MENU.length)
})

test('the app’s own reader finds exactly those wines on the sample menu, which stays small', async () => {
  const picture = readFileSync(new URL('./fixtures/sample-menu.jpg', import.meta.url))
  assert.ok(picture.length < 60_000, `${picture.length} bytes`)
  const data = createRequire(import.meta.url).resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')
  const worker = await createWorker('eng', 1, { langPath: dirname(data), cacheMethod: 'none' })
  try {
    const { data: read } = await worker.recognize(picture)
    assert.deepEqual(scanProblems(matchMenu(read.text, []).map((match) => match.line)), [])
  } finally {
    await worker.terminate()
  }
})

test('the flow picks the sample menu by the date in the picture, with or without a year, and never the simulator’s own photos', async () => {
  const picture = new URL('./fixtures/sample-menu.jpg', import.meta.url)
  const { exif } = await sharp(readFileSync(picture)).metadata()
  const taken = [...(exif?.toString('latin1') ?? '').matchAll(/(\d{4}):(\d\d):(\d\d) (\d\d):\d\d:\d\d/g)]
  assert.ok(taken.length > 0, 'the picture has no date, so it would get the day of the run')
  // Every date in it is the same one, long past, and at noon: no time zone's morning or night.
  assert.equal(new Set(taken.map(([date]) => date)).size, 1)
  const [, year, month, day, hour] = taken[0].map(Number)
  assert.ok(year < new Date().getFullYear() - 1 && hour === 12, taken[0][0])

  const flow = readFileSync(new URL('../mobile/flows/menu-scan.yaml', import.meta.url), 'utf8')
  const names = [...flow.matchAll(/"(Photo, .*)"/g)].map(([, name]) => name)
  assert.equal(new Set(names).size, 1, names.join(' '))
  // Maestro wants the whole label to match, whatever the case.
  const picks = (label: string) => new RegExp(`^(?:${names[0]})$`, 'is').test(label)
  const label = (date: Date, withYear: boolean) => `Photo, ${date.toLocaleDateString('en-US', { month: 'long', day: '2-digit', ...(withYear && { year: 'numeric' }) })}, 12:02 PM`
  for (const withYear of [true, false]) {
    assert.ok(picks(label(new Date(year, month - 1, day), withYear)), label(new Date(year, month - 1, day), withYear))
    // Its own photos, and the days around them for another time zone.
    for (const own of [[2009, 9, 9], [2012, 7, 8], [2018, 2, 30]]) for (const near of [-1, 0, 1]) {
      const theirs = label(new Date(own[0], own[1], own[2] + near), withYear)
      assert.ok(!picks(theirs), theirs)
    }
  }
  assert.ok(!picks('Photo, March 31, 2018, 5:14 AM'))
})
