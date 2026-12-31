// One wine that can't be ranked never costs the rest of the list, and the failure
// is reported without a word of the menu (#936). Every wine here is made up.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import type { ParsedMenuWine } from '../src/menuMatch.ts'
import type { Wine } from '../src/types.ts'

const sent: { error: Error; context: Record<string, unknown> }[] = []
Object.assign(globalThis, { scanReports: sent })
const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  plugins: [{
    name: 'fake-analytics',
    enforce: 'pre',
    resolveId: (id) => (id.endsWith('/analytics') ? '\0analytics' : null),
    load: (id) => (id === '\0analytics' ? 'export const captureError = (error, context) => void globalThis.scanReports.push({ error, context })' : null),
  }],
})
after(() => vite.close())
const load = <T>(path: string) => vite.ssrLoadModule(path) as Promise<T>
const { isUnranked, matchParsedMenuWines, menuCard } = await load<typeof import('../src/menuMatch.ts')>('/src/menuMatch.ts')
const { cardKeys, cardsNow, menuPrediction, updateOffered, withPhoto } = await load<typeof import('../src/lib/menuResults.ts')>('/src/lib/menuResults.ts')
const { hasType, menuMatchTaste, menuMatchToTriedDraft, menuMatchToWishlist } = await load<typeof import('../src/lib/wishlist.ts')>('/src/lib/wishlist.ts')
const { withoutInput } = await load<typeof import('../src/lib/scanErrorReport.ts')>('/src/lib/scanErrorReport.ts')
const { appFailure } = await load<typeof import('../src/lib/scanFailure.ts')>('/src/lib/scanFailure.ts')

const warn = console.warn
beforeEach(() => {
  sent.length = 0
  console.warn = () => {}
})
after(() => void (console.warn = warn))

const SECRET = 'Hollow Lantern'
const wine = (name: string): ParsedMenuWine => ({ vintage: '2021', name, price: '$40' })
/** A wine whose grape can't be read, by an error that quotes the menu. */
const broken = (): ParsedMenuWine => ({
  ...wine(SECRET),
  winery: 'Tin Gate',
  description: 'Smoke and plum',
  get varietal(): string {
    throw new TypeError(`cannot read "${SECRET}"\n    at ${SECRET} 40`)
  },
})
const cellar = [
  { id: 'a', name: 'Old Mill Malbec', winery: '', vintage: 2019, type: 'Red', varietal: 'Malbec', region: '', price: null, rating: 9, ratingEnjoyment: 9, status: 'tried', notes: '', taste: {}, addedAt: 1 },
] as unknown as Wine[]
const GOOD = [wine('Orchard Bend Malbec'), wine('Stone Gate Merlot'), wine('Hill House Sancerre')]
const rank = (wines: ParsedMenuWine[], tried = cellar) => matchParsedMenuWines(wines, tried, 'taste_first', null)

test('a wine that throws is shown last without a score, and the others are as they would be without it', () => {
  const matches = rank([GOOD[0]!, broken(), GOOD[1]!, GOOD[2]!])
  assert.equal(matches.length, 4)
  assert.deepEqual(matches.filter((m) => !m.unscored), rank(GOOD))
  const at = matches.findIndex((m) => m.unscored)
  const card = menuCard(matches, at)
  assert.deepEqual([card.unknown, card.topPick, card.canShare, card.reasons], [true, false, false, []])
  assert.equal(menuCard(matches, 0).topPick, true)
  const { line, wineName, winery, price, description } = matches[at]!
  assert.deepEqual({ line, wineName, winery, price, description }, { line: `2021 Tin Gate ${SECRET}`, wineName: SECRET, winery: 'Tin Gate', price: '$40', description: 'Smoke and plum' })
})

test('its card can be drawn, updated and saved', () => {
  const basis = { wines: cellar, rankingPreference: 'taste_first' as const, tastePrior: null, cellar: 'account' as const }
  for (const read of [[...GOOD, broken()], [broken()]]) {
    const list = withPhoto(null, read, basis)
    assert.equal(new Set(cardKeys(list)).size, read.length)
    assert.equal(cardsNow(list.matches, cellar, 'taste_first', null).length, read.length)
    updateOffered({ ...list, wines: [], cellar: 'none' }, basis, { pro: true, detailsLocked: false })
    const match = list.matches.find((m) => m.unscored)!
    assert.equal(menuMatchTaste(match), null)
    assert.equal(menuPrediction(match, cellar, 'taste_first', null), null)
    for (const draft of [menuMatchToWishlist(match), menuMatchToTriedDraft(match)]) {
      assert.deepEqual([draft.name, draft.winery, draft.vintage, draft.price], [SECRET, 'Tin Gate', 2021, 40])
      assert.equal(hasType(draft), false, 'the save form asks for the type')
    }
  }
})

test('fields of the wrong kind, or no wine at all, still give a card', () => {
  const odd = [{ vintage: 2021, name: 'Long Field', price: 30 }, { vintage: null, name: null, winery: 'Tin Gate' }, null, {}] as unknown as ParsedMenuWine[]
  const matches = rank([...GOOD, ...odd])
  assert.deepEqual(matches.filter((m) => m.unscored).map((m) => m.line), ['2021 Long Field', 'Tin Gate', 'Unnamed wine', 'Unnamed wine'])
})

test('a cellar that cannot be read costs the scores, not the list', () => {
  const matches = rank(GOOD, [{ ...cellar[0]!, varietal: null } as unknown as Wine])
  assert.deepEqual(matches.map((m) => m.wineName), GOOD.map((w) => w.name))
  assert.equal(isUnranked(matches), true)
  assert.equal(sent.length, 1)
})

test('the failure is reported once per list, with counts and nothing from the menu', () => {
  const list = [GOOD[0]!, broken(), broken()]
  rank(list)
  rank(list)
  assert.equal(sent.length, 1)
  const { error, context } = sent[0]!
  assert.deepEqual(context, { source: 'scan_results', wines: 3, wines_failed: 2 })
  assert.deepEqual([error.name, error.message], ['TypeError', 'A scanned wine could not be ranked'])
  assert.doesNotMatch(JSON.stringify([error.stack, error.cause, { ...error }]), /Hollow|Lantern|Tin Gate|plum/)
  rank(GOOD)
  assert.equal(sent.length, 1, 'a list that ranks reports nothing')
})

test('what is sent keeps the kind of error and where it was thrown, on Android and iPhone, and never its words', () => {
  const quoting = (stack: string, extra: object = {}) =>
    Object.assign(new SyntaxError(`Unexpected token in "${SECRET}\n  at ${SECRET} (12:30)"`, { cause: new Error(SECRET) }), { stack, menu: SECRET }, extra)
  const chrome = ['    at rank (https://localhost/assets/index-a1.js:1:20)', '    at async https://localhost/assets/index-a1.js:2:3']
  const safari = ['rank@capacitor://localhost/assets/index-a1.js:1:20', '@capacitor://localhost/assets/index-a1.js:2:3']
  const message = quoting('').message
  for (const [stack, frames] of [
    [`SyntaxError: ${message}\n${chrome.join('\n')}`, chrome],
    // A message changed after the throw no longer matches the head of the stack.
    [`SyntaxError: ${SECRET}\n    at ${SECRET} (12:30)\n${chrome.join('\n')}\n    at Array.map (<anonymous>)`, chrome],
    [`${safari.join('\n')}\nmap@[native code]`, safari],
  ] as const) {
    const safe = withoutInput(quoting(stack), 'Ours')
    assert.deepEqual(safe.stack!.split('\n'), ['SyntaxError: Ours', ...frames])
    assert.equal(safe.message, 'Ours')
    assert.deepEqual([safe.cause, 'menu' in safe], [undefined, false])
  }
  assert.equal(withoutInput(quoting('', { name: SECRET }), 'Ours').name, 'Error', 'a name can be anything too')
  for (const thrown of [SECRET, { message: SECRET }, null, undefined]) {
    assert.equal(withoutInput(thrown, 'Ours').stack, 'Error: Ours')
  }
})

test('an error in the app after the answer does not blame the photo or the connection', () => {
  const failure = appFailure('menu')
  assert.doesNotMatch(`${failure.title} ${failure.detail}`, /couldn't read|closer|another photo|offline|connection/i)
  assert.deepEqual([failure.anotherPhoto, failure.retrySame, failure.scanKept, failure.reason], [false, true, false, 'app_error'])
})
