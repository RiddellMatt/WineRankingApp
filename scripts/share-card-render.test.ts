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
    lineTo() {}, arc() {}, ellipse() {}, beginPath() {}, fill() {}, stroke() {}, clip() {}, save() {}, restore() {}, fillRect() {},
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
    assert.ok(names.length <= 3 && names.at(-1)!.text.endsWith('…'), id)
    assert.ok(inside.some((d) => d.text === '9.25') && inside.some((d) => d.text === "From Alex's cellar"))
    const hasNote = inside.some((d) => d.text.startsWith('"'))
    const allRows = ['Light', 'Smooth', 'Dry'].every((label) => inside.some((d) => d.text === label))
    assert.ok(!hasNote || allRows, `${id}: a taste row was cut before the note`)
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
