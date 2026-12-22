import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { after, before, beforeEach } from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import { SHARE_CARD_FORMATS, SHARE_DESTINATIONS, shareCardFormatById, type ShareCardFormatId } from '../src/lib/shareCardFormats'

/** Share cards (#483): what is loaded before drawing, and where everything lands, on a stand-in canvas. */

interface Drawn {
  text: string
  font: string
  color: string
  x: number
  y: number
  size: number
}

let server: ViteDevServer
let card: typeof import('../src/lib/shareWineCard')
let assets: typeof import('../src/lib/shareCardAssets')
let drawn: Drawn[] = []
/** Every rounded box: the first is the panel. */
let boxes: { top: number; bottom: number }[] = []
let answer: (url: string, signal: AbortSignal) => Promise<Response>
let asked: string[] = []
let registered: string[] = []
let warnings = 0

const px = (font: string) => Number(/(\d+)px/.exec(font)![1])
const ok = async () => new Response(new Uint8Array(8))

function fakeContext() {
  return {
    font: '10px sans-serif',
    fillStyle: '',
    textAlign: 'left',
    measureText(text: string) {
      return { width: [...text].length * px(this.font) * 0.55 }
    },
    fillText(text: string, x: number, y: number) {
      drawn.push({ text, font: this.font, color: String(this.fillStyle), x, y, size: px(this.font) })
    },
    drawImage(_: unknown, x: number, y: number, width: number, height: number) {
      drawn.push({ text: '[wordmark]', font: '', color: '', x, y, size: width / height })
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    moveTo: (_: number, y: number) => void boxes.push({ top: y, bottom: y }),
    lineTo() {}, arc() {}, ellipse() {}, beginPath() {}, fill() {}, stroke() {}, clip() {}, fillRect() {},
    saved: [] as string[],
    save() {
      this.saved.push(this.font)
    },
    restore() {
      this.font = this.saved.pop()!
    },
    quadraticCurveTo: (_: number, y: number) => void (boxes.at(-1)!.bottom = Math.max(boxes.at(-1)!.bottom, y)),
    closePath() {},
  }
}

before(async () => {
  Object.assign(globalThis, {
    document: {
      createElement: () => ({ getContext: fakeContext, toBlob: (done: (b: Blob) => void) => done(new Blob(['png'])) }),
      fonts: { add: (face: { family: string }) => registered.push(face.family) },
    },
    FontFace: class {
      family: string
      constructor(family: string) {
        this.family = family
      }
      async load() {}
    },
    Image: class {
      async decode() {}
    },
    fetch: (url: string, init: { signal: AbortSignal }) => {
      asked.push(url)
      return answer(url, init.signal)
    },
  })
  console.warn = () => void warnings++
  server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
})
after(() => server.close())

/** Fresh modules, as after a cold launch. */
beforeEach(async () => {
  server.moduleGraph.invalidateAll()
  card = (await server.ssrLoadModule('/src/lib/shareWineCard.ts')) as typeof card
  assets = (await server.ssrLoadModule('/src/lib/shareCardAssets.ts')) as typeof assets
  drawn = []
  boxes = []
  asked = []
  registered = []
  warnings = 0
  answer = ok
})

const wine = {
  id: 'w', name: 'Barolo Cannubi', vintage: 2018, winery: 'Marchesi di Barolo', varietal: 'Nebbiolo',
  region: 'Piedmont, Italy', type: 'Red', notes: '', taste: {}, status: 'tried',
}
const note = 'Dried rose, tar and sour cherry with a long, dusty finish. '.repeat(9).slice(0, 500)
const longName = 'Pošip Čara Žlahtina Grand Reserve Single Vineyard Old Vines Selection of the Island Family'
const inputs = {
  A: { wine, score: 8.75 },
  B: { wine: { ...wine, notes: note }, score: 8.75, attribution: "From Alex's cellar" },
  C: { wine: { ...wine, name: longName, winery: `${longName} and Sons Winery`, notes: note }, score: 9.25, attribution: "From Alex's cellar" },
  D: { wine: { ...wine, name: 'House red', vintage: null, winery: '', varietal: '', region: '' }, score: 2 },
  E: { wine, score: 85, scoreMax: 100, scoreLabel: '85 match' },
}

async function render(key: keyof typeof inputs, format: ShareCardFormatId) {
  drawn = []
  boxes = []
  await card.renderShareWineCard(inputs[key] as unknown as Parameters<typeof card.renderShareWineCard>[0], format)
  const domain = drawn.at(-1)!
  return { panel: boxes[0]!, domain, inside: drawn.slice(0, -1), height: shareCardFormatById(format).height }
}

test('the panel is as tall as its content and sits centred with the domain', async () => {
  for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
    for (const { id } of SHARE_CARD_FORMATS) {
      const { panel, domain, inside, height } = await render(key, id)
      const where = `${key} ${id}`
      assert.equal(domain.text, 'decantiwine.com', where)
      assert.ok(Math.abs(panel.top - (height - domain.y)) <= 2, `${where}: margins ${panel.top} and ${height - domain.y}`)
      assert.ok(panel.top >= 36, `${where}: panel starts at ${panel.top}`)
      const lowest = Math.max(...inside.map((d) => d.y))
      assert.ok(panel.bottom - lowest > 0 && panel.bottom - lowest <= 80, `${where}: ${panel.bottom - lowest}px under the last line`)
    }
  }
})

test('a post without notes has a large score and name, and fills the card', async () => {
  const { panel, domain, inside, height } = await render('A', 'instagram-post')
  assert.ok(inside.find((d) => d.text === '8.75')!.size >= 128)
  assert.ok(inside.find((d) => d.text.startsWith('Barolo Cannubi'))!.size >= 72)
  assert.ok((domain.y - panel.top) / height >= 0.6)
})

test('long text is cut in order: notes, then taste rows; the name keeps 3 lines and the winery 2', async () => {
  for (const { id } of SHARE_CARD_FORMATS) {
    const { inside } = await render('C', id)
    const names = inside.filter((d) => d.font.includes('Display'))
    assert.ok(names.length <= 3 && names.at(-1)!.text.endsWith('… 2018'), id)
    assert.ok(inside.some((d) => d.text === '9.25') && inside.some((d) => d.text === "From Alex's cellar"))
    const hasNote = inside.some((d) => d.text.startsWith('"'))
    const allRows = ['Light', 'Smooth', 'Dry'].every((label) => inside.some((d) => d.text === label))
    assert.ok(!hasNote || allRows, `${id}: a taste row was cut before the note`)
  }
})

const pichon = 'Château Pichon Longueville Comtesse de Lalande Grand Cru Classé'
const longNames = [
  [pichon, 1996],
  ['Dr. Loosen Wehlener Sonnenuhr Riesling Spätlese Alte Reben', 2019],
  ['Marchesi Antinori Tignanello Toscana Indicazione Geografica Tipica', 2019],
] as const

test('a long name is cut before its vintage, in every format', async () => {
  for (const [name, vintage] of longNames) {
    for (const { id } of SHARE_CARD_FORMATS) {
      drawn = []
      boxes = []
      await card.renderShareWineCard({ wine: { ...wine, name, vintage }, score: 9 } as never, id)
      const lines = drawn.filter((d) => d.font.includes('Display')).map((d) => d.text)
      const where = `${vintage} ${id}: ${lines.join(' / ')}`
      assert.ok(lines.length <= 3 && lines.at(-1)!.endsWith(` ${vintage}`), where)
      assert.ok(lines.join(' ') === `${name} ${vintage}` || lines.at(-1)!.endsWith(`… ${vintage}`), where)
    }
  }
})

/** The year card's favourite bottle: the lines of its name, and where the title landed. */
async function yearCard(name: string, winery: string, vintage: number | null, format: 'post' | 'story', full = true) {
  const year = (await server.ssrLoadModule('/src/lib/yearInWineCard.ts')) as typeof import('../src/lib/yearInWineCard')
  drawn = []
  await year.renderYearInWineCard(
    {
      year: 2026, tastings: 24, newWines: 15, grapes: full ? 9 : 0,
      countries: full ? [{ label: 'France', count: 8 }] : [], places: [],
      topGrape: full ? { label: 'Nebbiolo', count: 6 } : null,
      tasteLine: full ? 'Bold, dry reds with structure' : null,
      topWines: [{ wine: { ...wine, name, winery, vintage }, score: 9.5 }],
    } as never,
    format,
  )
  const titles = drawn.filter((d) => d.text === 'My 2026')
  const last = drawn.slice(drawn.lastIndexOf(titles.at(-1)!))
  const lines = last.filter((d) => d.font.includes('Display') && d.size < 60 && d.text !== 'in wine').map((d) => d.text)
  return { lines, titles: titles.map((d) => d.y), domain: last.at(-1)! }
}

test("the year card's favourite is never rewritten: a long name is cut before its vintage", async () => {
  // Names that begin with their producer, which is also on the line below.
  const prefixed = [
    [pichon, 'Château Pichon Longueville Comtesse de Lalande', 1996],
    ['Domaine Jean-Louis Chave Hermitage Rouge Cuvée Cathelin Grande Réserve', 'Domaine Jean', 1990],
    ['Ridge & Sons Family Estate Reserve Old Vine Zinfandel Collection', 'Ridge', 2019],
  ] as const
  for (const format of ['post', 'story'] as const) {
    for (const [name, winery, vintage] of [...prefixed, ...longNames.map(([n, v]) => [n, '', v] as const)]) {
      const { lines } = await yearCard(name, winery, vintage, format)
      const shown = lines.join(' ')
      const where = `${format}: ${lines.join(' / ')}`
      assert.ok(lines.length <= 2 && shown.endsWith(`… ${vintage}`), where)
      assert.ok(name.startsWith(shown.slice(0, -`… ${vintage}`.length)) && shown.startsWith(name.split(' ')[0]!), where)
    }
  }
  assert.deepEqual((await yearCard('Ridge Geyserville', 'Ridge', 2019, 'post')).lines.join(' '), 'Ridge Geyserville 2019')
})

test('only a year card with little to say is moved down', async () => {
  for (const format of ['post', 'story'] as const) {
    assert.equal((await yearCard('Barolo', '', 2018, format)).titles.length, 1)
    const short = await yearCard('House red', '', null, format, false)
    assert.equal(short.titles.length, 2)
    assert.ok(short.titles[1]! - short.titles[0]! > 100, `${format}: ${short.titles}`)
    assert.equal(short.domain.y, format === 'post' ? 1280 : 1810)
  }
})

test('the score is in the card text colour, and a menu match keeps its label', async () => {
  const low = await render('D', 'square')
  assert.equal(low.inside.find((d) => d.text === '2')!.color, card.COLORS.text)
  const match = await render('E', 'square')
  assert.ok(match.inside.some((d) => d.text === '85') && match.inside.some((d) => d.text === 'match'))
})

test('no serif or slanted type, and the wordmark keeps its shape', async () => {
  const { inside } = await render('B', 'instagram-post')
  for (const { font } of inside) assert.doesNotMatch(font, /italic|Georgia|(?<!sans-)serif/)
  const mark = inside.find((d) => d.text === '[wordmark]')!
  assert.ok(Math.abs(mark.size / (1823 / 762) - 1) < 0.01)
  assert.ok(!inside.some((d) => d.text === 'Decanti'))
})

test('accented names load their own font file, in both faces', async () => {
  const files = (text: string) => assets.cardFontFilesFor(text).map((f) => f.file)
  assert.deepEqual(files('Barolo'), ['plus-jakarta-sans-latin-wght-normal.woff2', 'inter-latin-wght-normal.woff2'])
  assert.ok(files('Pošip').includes('plus-jakarta-sans-latin-ext-wght-normal.woff2') && files('Pošip').includes('inter-latin-ext-wght-normal.woff2'))
  for (const font of assets.cardFontFilesFor('Aš Ω ά Я Ѣ ạ')) assert.ok(font.url?.includes(font.file), font.file)
})

test('a failed file still draws a card, and is asked for again next time', async () => {
  answer = async () => {
    throw new TypeError('offline')
  }
  const { inside } = await render('A', 'instagram-post')
  assert.equal(inside[0]!.text, 'Decanti')
  assert.ok(warnings > 0)
  assert.deepEqual(registered, [])

  answer = ok
  const again = await render('A', 'instagram-post')
  assert.equal(again.inside[0]!.text, '[wordmark]')
  assert.equal(registered.length, 2)

  asked = []
  await render('A', 'instagram-post')
  assert.deepEqual(asked, [], 'what loaded is kept')
})

test('a file that never answers is given up on after 3 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  answer = (_, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  let done = false
  const waiting = render('A', 'instagram-post').then(() => (done = true))
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(2999)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(done, false)
  t.mock.timers.tick(1)
  await waiting
  assert.equal(drawn[0]!.text, 'Decanti')
})

test('the share targets have full names and neutral icons', () => {
  assert.deepEqual(SHARE_DESTINATIONS.map((d) => d.label), ['Instagram post', 'Instagram story', 'TikTok', 'Messages', 'More'])
  const css = readFileSync('src/index.css', 'utf8')
  assert.doesNotMatch(css, /share-destination-icon-|#dd2a7b/)
})
