import assert from 'node:assert/strict'
import test from 'node:test'
import { matchMenu, matchParsedMenuWines, type ParsedMenuWine } from '../src/menuMatch.ts'
import { predictScore, type WineLike } from '../src/lib/predictScore.ts'
import { buildTastePrior, type TastePrior } from '../src/lib/tasteQuiz.ts'
import { menuMatchToTriedDraft, menuMatchToWishlist, menuScoreWords } from '../src/lib/wishlist.ts'
import type { Wine, WineType } from '../src/types.ts'

// A saved wine follows the scan card's rule: a grape speaks only for its own type (#557).

const bottle = (name: string, fields: Partial<Wine>, rating: number): Wine =>
  ({
    id: name, name, winery: '', vintage: 2019, type: 'Red', varietal: '', region: '', price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1, ...fields,
  }) as unknown as Wine
const likely = (wine: WineLike, cellar: Wine[], prior: TastePrior | null = null) => predictScore(wine, cellar, 'taste_first', prior)
const reasons = (wine: Partial<ParsedMenuWine>, cellar: Wine[]) =>
  matchParsedMenuWines([{ vintage: '2020', name: 'Hill House', price: '$60', ...wine }], cellar, 'taste_first')[0]!.reasons

const redPinot = bottle('P', { varietal: 'Pinot Noir' }, 9)
const cellar = [redPinot, bottle('C', { type: 'Sparkling', varietal: 'Macabeo' }, 3), bottle('M', { varietal: 'Merlot' }, 9), bottle('S', { varietal: 'Syrah' }, 9)]
const lovesPinot = buildTastePrior(
  { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: { 'pinot noir': 'love' }, explore: 'mix' }, 1)

test('a scanned sparkling Pinot Noir and the wine saved from it have the same likely score', () => {
  const match = matchParsedMenuWines([{ vintage: '2020', name: 'Schramsberg Blanc de Noirs Pinot Noir', price: '$60' }], cellar, 'taste_first')[0]!
  const saved = menuMatchToWishlist(match)
  assert.equal(saved.type, 'Sparkling')
  for (const prior of [null, lovesPinot]) {
    const card = predictScore({ ...menuMatchToTriedDraft(match), ...menuScoreWords(match) }, cellar, 'taste_first', prior, null)!
    assert.deepEqual(likely(saved, cellar, prior), card, prior ? 'with the quiz' : 'no quiz')
    if (!prior) assert.deepEqual([card.score, card.basis], [6.5, 'your 1 sparkling wine'])
  }
  // The spec's example: the same ratings with a value score of 9, on the balanced ranking.
  const valued = cellar.map((w) => ({ ...w, ratingValue: 9 }))
  assert.equal(predictScore(saved, valued, 'balanced')!.score, 7.75)
})

test('a style-named wine has the same likely score on its card and once saved, with the quiz', () => {
  const dryReds = buildTastePrior(
    { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: {}, explore: 'mix' }, 1)
  const sweet = buildTastePrior(
    { types: ['White'], sweetness: 'sweet', coffee: 'sweet', zest: 'smooth', texture: 'cream', bubbles: 'love', grapes: {}, explore: 'mix' }, 1)
  for (const [name, type, prior, score] of [
    ['Beringer White Zinfandel', 'Rosé', dryReds, 7],
    ['Saracco Moscato d’Asti', 'Sparkling', dryReds, 4.5],
    ['Saracco Moscato d’Asti', 'Sparkling', sweet, 7],
  ] as const) {
    const match = matchParsedMenuWines([{ vintage: '2020', name, price: '$40' }], [], 'taste_first', prior)[0]!
    const saved = menuMatchToWishlist(match)
    assert.equal(saved.type, type)
    const card = predictScore({ ...menuMatchToTriedDraft(match), ...menuScoreWords(match) }, [], 'taste_first', prior, null)!
    assert.equal(card.score, score, name)
    assert.deepEqual(likely(saved, [], prior), card, name)
  }
})

test('the quiz speaks for a grape only when the wine is that grape’s own type', () => {
  const fizz = { name: 'Hill House', type: 'Sparkling' as const }
  assert.deepEqual(likely({ ...fizz, varietal: 'Pinot Noir' }, [], lovesPinot), likely(fizz, [], lovesPinot))
  assert.ok(likely({ name: 'Hill House', type: 'Red', varietal: 'Pinot Noir' }, [], lovesPinot)!.score > likely(fizz, [], lovesPinot)!.score)
})

test('a red saved with a white grape keeps the red profile', () => {
  const hill = { name: 'Hill House', type: 'Red' as const }
  assert.deepEqual(likely({ ...hill, varietal: 'Riesling' }, [], lovesPinot), likely(hill, [], lovesPinot))
})

test('a wine with no type still rests on its grape', () => {
  const cab = [bottle('Cab', { varietal: 'Cabernet Sauvignon' }, 9), ...cellar]
  const unsure = matchMenu('CHAMPAGNE\n2019 Caymus Cabernet Sauvignon 90', [], 'taste_first')[0]!
  const draft = menuMatchToWishlist(unsure)
  assert.equal(draft.type, null)
  assert.equal(likely(draft, cab)!.basis, 'the Cabernet Sauvignon you rated')
})

test('an explicit null still means no grape counts', () => {
  assert.doesNotMatch(likely({ name: 'Hill House', varietal: 'Pinot Noir', grapeType: null }, cellar)!.basis, /Pinot/)
})

test('in the form, switching the type drops the red ratings and switching back restores them', () => {
  const at = (type: WineType) => likely({ name: 'Hill House', winery: '', varietal: 'Pinot Noir', region: '', type }, cellar)!
  const red = at('Red')
  assert.equal(red.basis, 'the Pinot Noir you rated')
  assert.equal(at('Sparkling').basis, 'your 1 sparkling wine')
  assert.ok(at('Sparkling').score < red.score)
  assert.deepEqual(at('Red'), red)
  assert.equal(likely({ name: 'Hill House', varietal: 'Pinot Noir', type: 'Sparkling' }, cellar.slice(0, 2)), null)
})

test('a white is scored from white ratings of its grape', () => {
  const whites = [bottle('R', { type: 'White', varietal: 'Riesling' }, 8), ...cellar]
  assert.equal(likely({ name: 'Hill House', varietal: 'Riesling', type: 'White' }, whites)!.basis, 'the Riesling you rated')
})

test('a grape tried only as another type is named with the wine’s own type', () => {
  const champagne = bottle('V', { type: 'Sparkling', varietal: 'Pinot Noir, Chardonnay' }, 9)
  assert.deepEqual(reasons({ type: 'Red', varietal: 'Pinot Noir' }, [champagne]), ["You haven't rated a red Pinot Noir yet"])
  assert.deepEqual(reasons({ type: 'White', varietal: 'Chardonnay' }, [champagne]), ["You haven't rated a white Chardonnay yet"])
  for (const [type, words] of [['Rosé', 'a rosé'], ['Sparkling', 'a sparkling'], ['Orange', 'an orange'], ['Dessert', 'a dessert'], ['Fortified', 'a fortified']] as const) {
    assert.deepEqual(reasons({ type, varietal: 'Pinot Noir' }, [redPinot]), [`You haven't rated ${words} Pinot Noir yet`])
  }
})

test('a name that is already a style gets no type word', () => {
  const misfiled = bottle('K', { type: 'Red', varietal: 'Champagne' }, 9)
  assert.deepEqual(reasons({ type: 'Sparkling', varietal: 'Champagne' }, [misfiled]), ["You haven't rated a Champagne yet"])
})

test('otherwise the sentence is unchanged', () => {
  const red = { type: 'Red', varietal: 'Pinot Noir' }
  assert.deepEqual(reasons(red, [bottle('U', { varietal: 'Pinot Noir' }, 0)]), ["You haven't rated a Pinot Noir yet"])
  assert.deepEqual(reasons(red, []), ['No Pinot Noir in your cellar yet — an adventure'])
  assert.deepEqual(reasons(red, [bottle('W', { type: 'Sparkling', varietal: 'Pinot Noir', status: 'wishlist' }, 0)]), ["You haven't rated a Pinot Noir yet"], 'a wishlist wine is not tried')
  assert.deepEqual(reasons({ name: 'Syrah Viognier' }, [bottle('F', { type: 'Rosé', varietal: 'Syrah' }, 9)]), ['New territory for your cellar'], 'a blend of unknown colour')
  // A style is not a grape, and its name already says the colour.
  assert.deepEqual(reasons({ type: 'Red', varietal: 'Red Blend' }, [bottle('B', { type: 'Rosé', varietal: 'Red Blend' }, 9)]), ["You haven't rated a Red Blend yet"])
})
