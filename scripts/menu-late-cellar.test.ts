// Results scored before the cellar finished loading (#569). The app walk is
// scripts/render-late-cellar.mjs; where a cellar came from is in account-cellar.test.ts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cardKeys, cardsNow, caughtUp, updateOffered, withPhoto, type MenuResults, type ScoreBasis } from '../src/lib/menuResults.ts'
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
const PRO = { pro: true, detailsLocked: false }
const offer = (list: MenuResults, now: ScoreBasis, locks = PRO) => updateOffered(list, now, locks)
const auto = (list: MenuResults, now: ScoreBasis, locks = PRO) => caughtUp(list, now, locks)
const seen = (list: MenuResults) => list.matches.map((m, i) => ({ ...m, card: menuCard(list.matches, i) }))

test('a late cellar leaves the list alone and offers what a scan after loading gives', () => {
  const early = withPhoto(null, MENU, basis([], 'none'))
  const rated = early.matches.findIndex((m) => /Grande Selection/.test(m.line))
  assert.equal(menuCard(early.matches, rated).unknown, true, 'the case needs a ranked list with this wine unknown')
  assert.equal(auto(early, basis(CELLAR, 'account')), null, 'nothing moves by itself')
  const after = offer(early, basis(CELLAR, 'account'))!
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
  const after = offer(early, basis(cellar, 'account'))!
  assert.deepEqual(after.matches.map((m) => m.wineName), ['Plain Creek Merlot', 'Orchard Bend Malbec'])
  assert.deepEqual(after, withPhoto(null, list, basis(cellar, 'account')))
})

test('a shelf of two photos equals the same photos scanned after loading, whenever the cellar loads', () => {
  const second = read('Second Row Merlot', 'Plain Creek Pinot Noir', 'Back Row Sauvignon Blanc')
  const early = basis([], 'none')
  const late = basis(CELLAR, 'account')
  const fresh = withPhoto(withPhoto(null, MENU, late), second, late)
  assert.equal(fresh.matches.length, 7, 'the wine in both photos is listed once')
  assert.deepEqual(offer(withPhoto(withPhoto(null, MENU, early), second, early), late), fresh, 'after both')
  assert.deepEqual(withPhoto(withPhoto(null, MENU, early), second, late), fresh, 'while the second is read')
})

test('the basic scan is offered the same way', () => {
  const wines = readMenuText('2021 Plain Creek Pinot Noir 48\n2021 Hill House Grande Selection 44\n2020 Orchard Bend Malbec 39')
  assert.equal(wines.length, 3)
  assert.deepEqual(offer(withPhoto(null, wines, basis([], 'none')), basis(CELLAR, 'account')), withPhoto(null, wines, basis(CELLAR, 'account')))
})

test('a scan is scored by the cellar that is there when it ends, not when it began', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  assert.match(src, /basisRef\.current = \{ wines, rankingPreference, tastePrior, cellar: cellarSource \}/)
  assert.match(src, /await ocrImage\([^\n]*\n\s*const results = withPhoto\(null, readMenuText\(text\), basisRef\.current\)/)
  assert.match(src, /const results = withPhoto\(append, parsed, basisRef\.current\)/)
  // The third is a screenshot build's sample menu, scored the same way (#611).
  assert.equal(src.match(/withPhoto\(/g)?.length, 3)
  assert.equal(src.match(/withPhoto\([^\n]*, basisRef\.current\)/g)?.length, 3)
})

test('the person’s own edits never move a ranked list, or offer to', () => {
  for (const source of ['none', 'copy', 'account'] as const) {
    const list = withPhoto(null, MENU, basis(CELLAR, source))
    const pinot = bottle('Plain Creek Pinot Noir', 'Pinot Noir', 10)
    for (const wines of [[...CELLAR, pinot], CELLAR.slice(1), [], CELLAR.map((w) => ({ ...w }))]) {
      assert.equal(auto(list, basis(wines, source)), null, source)
      assert.equal(offer(list, basis(wines, source)), null, source)
    }
  }
  // Another shelf photo scores its own wines by the cellar as it is now, and leaves the others.
  const list = withPhoto(null, MENU, basis([], 'account'))
  const more = withPhoto(list, read('Second Row Merlot'), basis(CELLAR, 'account'))
  for (const m of list.matches) assert.ok(more.matches.includes(m))
})

test('an unranked list still ranks with the first rating or the quiz, once', () => {
  const list = withPhoto(null, MENU, basis([], 'account', null))
  assert.equal(auto(list, basis([], 'account', null)), null)
  for (const now of [basis([], 'account'), basis(CELLAR, 'account', null)]) {
    const ranked = auto(list, now)!
    assert.deepEqual(ranked, withPhoto(null, MENU, now))
    assert.equal(auto(ranked, now), null)
  }
})

test('the quiz ranks a list whose late cellar is still waiting on the button, without that cellar', () => {
  const list = withPhoto(null, MENU, basis([], 'none', null))
  const loaded = basis(CELLAR, 'account', null)
  assert.equal(auto(list, loaded), null)
  assert.ok(offer(list, loaded))
  const quizzed = basis(CELLAR, 'account')
  const ranked = auto(list, quizzed)!
  assert.deepEqual(ranked, withPhoto(null, MENU, basis([], 'none')))
  assert.deepEqual(offer(ranked, quizzed), withPhoto(null, MENU, quizzed))
})

test('the copy and then the account can each offer, and a tap ends the offer', () => {
  const copy = CELLAR.slice(1)
  const early = withPhoto(null, MENU, basis([], 'none'))
  const byCopy = offer(early, basis(copy, 'copy'))!
  assert.deepEqual(byCopy, withPhoto(null, MENU, basis(copy, 'copy')))
  assert.equal(offer(byCopy, basis(copy, 'copy')), null)
  const refreshed = offer(byCopy, basis(CELLAR, 'account'))!
  assert.deepEqual(refreshed, withPhoto(null, MENU, basis(CELLAR, 'account')))
  assert.equal(offer(refreshed, basis(CELLAR, 'account')), null)
  assert.equal(auto(refreshed, basis(CELLAR, 'account')), null)
})

test('a cellar that would show nothing new offers nothing, then or after a later edit', () => {
  const early = withPhoto(null, MENU, basis([], 'none'))
  const loaded = basis([], 'account')
  assert.equal(offer(early, loaded), null)
  const noted = auto(early, loaded)!
  assert.deepEqual(seen(noted), seen(early))
  assert.deepEqual(cardKeys(noted), cardKeys(early))
  assert.equal(auto(noted, loaded), null)
  assert.equal(offer(noted, basis(CELLAR, 'account')), null)
})

test('what only Pro can see is not a change for someone without it', () => {
  // A wine they rated changes the likely score, which is behind the lock, and the button's label.
  const list = withPhoto(null, read('Orchard Bend Malbec'), basis([], 'none'))
  const loaded = basis([bottle('Old Pinot', 'Pinot Noir', 5)], 'account')
  assert.equal(offer(list, loaded, { pro: false, detailsLocked: true }), null)
})

test('cards keep their key when the list is updated, and two cards never share one', () => {
  const early = withPhoto(null, [...MENU, { ...MENU[0] }], basis([], 'none'))
  const byLine = (list: MenuResults) => new Map(cardKeys(list).map((key, i) => [key, list.matches[i].line]))
  assert.equal(new Set(cardKeys(early)).size, 6)
  const after = offer(early, basis(CELLAR, 'account'))!
  assert.notDeepEqual(after.matches.map((m) => m.line), early.matches.map((m) => m.line), 'the order must change')
  assert.deepEqual([...byLine(after)].sort(), [...byLine(early)].sort())
})

test('cards are drawn from the cellar that scored them while the update is waiting', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  assert.match(src, /const scoredBy = update && state\.phase === 'results' \? state\.wines : wines/)
  assert.match(src, /const prediction = detailsLocked \? null : menuPrediction\(m, scoredBy,/)
})

test('the offer floats: it shows only with results, is no part of the page, and nothing scrolls to make up for it', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  assert.match(src, /state\.phase === 'results' && <MenuUpdateOffer open=\{offered\} onUpdate=\{applyUpdate\} \/>/)
  assert.doesNotMatch(src, /scrollTo\(|scrollTop/)
  const css = readFileSync('src/index.css', 'utf8')
  assert.match(css, /\n\.floating-offer \{\s*position: fixed;/)
})

test('hidden text scrolls with the content, so it can’t make the page taller than the screen', () => {
  assert.match(readFileSync('src/index.css', 'utf8'), /\n\.content \{[^}]*position: relative;/)
})

test('the cards follow the cellar after the scan; order and percentages stay (#695)', () => {
  const list = withPhoto(null, MENU, basis(CELLAR, 'account'))
  const now = (wines: Wine[], from = list) => cardsNow(from.matches, wines, 'taste_first', lovesMalbec)
  const at = (cards: ReturnType<typeof now>, name: RegExp) => cards.find(({ match }) => name.test(match.line))!
  const scanned = at(now(CELLAR), /Grande/)
  assert.equal(scanned.match, list.matches[0], 'nothing happened: the very same card')
  assert.equal(scanned.button.inCellar, true)

  const deleted = now(CELLAR.slice(1))
  const gone = at(deleted, /Grande/)
  assert.deepEqual([gone.match.cellarWine, gone.button.label], [undefined, 'Add to cellar'])
  assert.doesNotMatch(gone.match.reasons.join(), /cellar/)
  assert.deepEqual(deleted.map(({ match }) => [match.line, match.score]), list.matches.map((m) => [m.line, m.score]))

  // A wine added since marks its card, and nothing else on it.
  const added = at(now([...CELLAR, bottle('Orchard Bend Malbec', 'Malbec', 8)]), /Malbec/)
  assert.equal(added.button.label, 'In your cellar')
  assert.equal(added.match, list.matches.find((m) => /Malbec/.test(m.line)))
  const older = { ...bottle('Orchard Bend Malbec', 'Malbec', 8), vintage: 2015 }
  assert.equal(at(now([...CELLAR, older]), /Malbec/).button.label, 'Add the 2021')

  // Deleted, but another vintage of it is still there.
  const other = { ...CELLAR[0], id: 'other', vintage: 2015 }
  assert.deepEqual([at(now([other]), /Grande/).match.cellarWine, at(now([other]), /Grande/).button.label], [other, 'Add the 2021'])
})
