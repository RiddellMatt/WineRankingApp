// Results scored before the cellar finished loading (#569). The app walk is
// scripts/render-late-cellar.mjs; where a cellar came from is in account-cellar.test.ts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cardKeys, caughtUp, withPhoto, type MenuResults, type ScoreBasis } from '../src/lib/menuResults.ts'
import { buildTastePrior } from '../src/lib/tasteQuiz.ts'
import type { CellarSource } from '../src/lib/useAccountCellar.ts'
import { menuCard, readMenuText, type ParsedMenuWine } from '../src/menuMatch.ts'
import type { Wine } from '../src/types.ts'

const lovesMalbec = buildTastePrior(
  { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: { malbec: 'love' }, explore: 'mix' },
  1,
)
const bottle = (name: string, varietal: string, rating: number, type = 'Red'): Wine =>
  ({
    id: name, name, winery: '', vintage: 2021, type, varietal, region: '', price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1,
  }) as unknown as Wine
const read = (...names: string[]): ParsedMenuWine[] => names.map((name) => ({ vintage: '2021', name, price: '$40' }))
const basis = (wines: Wine[], cellar: CellarSource, tastePrior: ScoreBasis['tastePrior'] = lovesMalbec): ScoreBasis =>
  ({ wines, cellar, tastePrior, rankingPreference: 'taste_first' })

const MENU = read('Plain Creek Pinot Noir', 'Hill House Grande Selection', 'Orchard Bend Malbec', 'Stone Gate Merlot', 'House Pour')
const CELLAR = [bottle('Hill House Grande Selection', 'Sauvignon Blanc', 9, 'White'), bottle('Old Merlot', 'Merlot', 5), bottle('Old Pinot', 'Pinot Noir', 5)]
const seen = (list: MenuResults) => list.matches.map((m, i) => ({ ...m, card: menuCard(list.matches, i) }))

test('a ranked list equals a scan after loading, once the cellar loads', () => {
  const early = withPhoto(null, MENU, basis([], 'none'))
  const rated = early.matches.findIndex((m) => /Grande Selection/.test(m.line))
  assert.equal(menuCard(early.matches, rated).unknown, true, 'the case needs a ranked list with this wine unknown')
  const after = caughtUp(early, basis(CELLAR, 'account'))!
  assert.deepEqual(seen(after), seen(withPhoto(null, MENU, basis(CELLAR, 'account'))))
  assert.match(after.matches[0].line, /Grande Selection/)
  assert.equal(after.matches[0].score, 90)
  assert.equal(after.matches[0].cellarWine, CELLAR[0])
  assert.equal(menuCard(after.matches, 0).topPick, true)
})

test('wines that tie after the load are in the order they were read, as in a new scan', () => {
  // The quiz puts the Malbec first; the cellar then scores both the same.
  const list = read('Plain Creek Merlot', 'Orchard Bend Malbec')
  const cellar = [bottle('Old Merlot', 'Merlot', 7), bottle('Old Malbec', 'Malbec', 7)]
  const early = withPhoto(null, list, basis([], 'none'))
  assert.match(early.matches[0].line, /Malbec/)
  const after = caughtUp(early, basis(cellar, 'account'))!
  assert.deepEqual(after.matches.map((m) => m.wineName), ['Plain Creek Merlot', 'Orchard Bend Malbec'])
  assert.deepEqual(after, withPhoto(null, list, basis(cellar, 'account')))
})

test('a shelf of two photos equals the same photos scanned after loading, whenever the cellar loads', () => {
  const second = read('Second Row Merlot', 'Plain Creek Pinot Noir', 'Back Row Sauvignon Blanc')
  const early = basis([], 'none')
  const late = basis(CELLAR, 'account')
  const fresh = withPhoto(withPhoto(null, MENU, late), second, late)
  assert.equal(fresh.matches.length, 7, 'the wine in both photos is listed once')
  assert.deepEqual(caughtUp(withPhoto(withPhoto(null, MENU, early), second, early), late), fresh, 'after both')
  assert.deepEqual(withPhoto(withPhoto(null, MENU, early), second, late), fresh, 'while the second is read')
})

test('the basic scan is scored again the same way', () => {
  const wines = readMenuText('2021 Plain Creek Pinot Noir 48\n2021 Hill House Grande Selection 44\n2020 Orchard Bend Malbec 39')
  assert.equal(wines.length, 3)
  assert.deepEqual(caughtUp(withPhoto(null, wines, basis([], 'none')), basis(CELLAR, 'account')), withPhoto(null, wines, basis(CELLAR, 'account')))
})

test('a scan is scored by the cellar that is there when it ends, not when it began', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  assert.match(src, /basisRef\.current = \{ wines, rankingPreference, tastePrior, cellar: cellarSource \}/)
  assert.match(src, /await ocrImage\([^\n]*\n\s*const results = withPhoto\(null, readMenuText\(text\), basisRef\.current\)/)
  assert.match(src, /const results = withPhoto\(append, parsed, basisRef\.current\)/)
  assert.equal(src.match(/withPhoto\(/g)?.length, 2)
})

test('the person’s own edits never move a ranked list', () => {
  for (const source of ['none', 'copy-loading', 'copy', 'account'] as const) {
    const list = withPhoto(null, MENU, basis(CELLAR, source))
    const pinot = bottle('Plain Creek Pinot Noir', 'Pinot Noir', 10)
    for (const wines of [[...CELLAR, pinot], CELLAR.slice(1), [], CELLAR.map((w) => ({ ...w }))]) {
      assert.equal(caughtUp(list, basis(wines, source)), null, source)
    }
  }
  // Another shelf photo scores its own wines by the cellar as it is now, and leaves the others.
  const list = withPhoto(null, MENU, basis([], 'account'))
  const more = withPhoto(list, read('Second Row Merlot'), basis(CELLAR, 'account'))
  for (const m of list.matches) assert.ok(more.matches.includes(m))
})

test('an unranked list still ranks with the first rating or the quiz, once', () => {
  const list = withPhoto(null, MENU, basis([], 'account', null))
  assert.equal(caughtUp(list, basis([], 'account', null)), null)
  for (const now of [basis([], 'account'), basis(CELLAR, 'account', null)]) {
    const ranked = caughtUp(list, now)!
    assert.deepEqual(ranked, withPhoto(null, MENU, now))
    assert.equal(caughtUp(ranked, now), null)
  }
})

test('a copy and then the account is one late load, and never loops', () => {
  const copy = CELLAR.slice(1)
  // Scored before either: nothing moves until the load ends.
  const early = withPhoto(null, MENU, basis([], 'none'))
  assert.equal(caughtUp(early, basis(copy, 'copy-loading')), null)
  const after = caughtUp(early, basis(CELLAR, 'account'))!
  assert.equal(caughtUp(after, basis(CELLAR, 'account')), null)
  // Scored by the copy, before the refresh.
  const byCopy = withPhoto(null, MENU, basis(copy, 'copy-loading'))
  assert.equal(caughtUp(byCopy, basis(copy, 'copy')), null, 'the load failed: the copy is what it was scored by')
  const refreshed = caughtUp(byCopy, basis(CELLAR, 'account'))!
  assert.deepEqual(refreshed, after)
  assert.equal(caughtUp(refreshed, basis(CELLAR, 'account')), null)
  // Scored after it.
  assert.equal(caughtUp(withPhoto(null, MENU, basis(CELLAR, 'account')), basis([...CELLAR], 'account')), null)
  // The account can't be reached: the copy is the end of the load.
  assert.deepEqual(caughtUp(early, basis(copy, 'copy')), withPhoto(null, MENU, basis(copy, 'copy')))
})

test('cards keep their key when the list is scored again, and two cards never share one', () => {
  const early = withPhoto(null, [...MENU, { ...MENU[0] }], basis([], 'none'))
  const byLine = (list: MenuResults) => new Map(cardKeys(list).map((key, i) => [key, list.matches[i].line]))
  assert.equal(new Set(cardKeys(early)).size, 6)
  const after = caughtUp(early, basis(CELLAR, 'account'))!
  assert.notDeepEqual(after.matches.map((m) => m.line), early.matches.map((m) => m.line), 'the order must change')
  assert.deepEqual([...byLine(after)].sort(), [...byLine(early)].sort())
  // The same order and scores: the same keys in the same places, so nothing on screen resets.
  assert.deepEqual(cardKeys(caughtUp(early, basis([], 'account'))!), cardKeys(early))
  const effect = readFileSync('src/components/MenuScan.tsx', 'utf8').match(/const next = caughtUp\([^]*?\n {2}\}, \[/)![0]
  assert.doesNotMatch(effect, /setOpenTaste|setSavedKeys|scroll/)
})

test('another account starts without the last one’s results', () => {
  assert.match(readFileSync('src/App.tsx', 'utf8'), /<ScanHub\s+key=\{accountId \?\? 'device'\}/)
})
