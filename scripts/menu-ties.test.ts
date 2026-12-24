import assert from 'node:assert/strict'
import test from 'node:test'
import { menuSweetness, tiePreference } from '../src/lib/menuTies.ts'
import { buildTastePrior, type TasteQuizAnswers } from '../src/lib/tasteQuiz.ts'
import {
  matchParsedMenuWines, mergeMenuMatches, rescoreMenuMatches, topPickCount,
  type MenuMatch, type ParsedMenuWine,
} from '../src/menuMatch.ts'
import type { Wine } from '../src/types.ts'

// Wines with the same match (#537): red or white first, then dry or sweet, then all of them are "Top pick".

const bottle = (type: Wine['type'], varietal: string, rating: number, fields: Partial<Wine> = {}): Wine =>
  ({
    id: `${type}${varietal}${rating}`, name: 'Bottle', winery: '', vintage: 2019, type, varietal, region: '', price: null, rating,
    ratingEnjoyment: rating, ratingScale: 10, status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1, ...fields,
  }) as unknown as Wine
const quiz = (answers: TasteQuizAnswers) => buildTastePrior(answers, 1)
const wine = (name: string, type: string | null = null, fields: Partial<ParsedMenuWine> = {}): ParsedMenuWine => ({ vintage: '2020', name, price: '$60', type, ...fields })
const names = (matches: MenuMatch[]) => matches.map((m) => m.scanned.name)
const picks = (matches: MenuMatch[]) => names(matches).slice(0, topPickCount(matches))
const rank = (wines: ParsedMenuWine[], cellar: Wine[], prior: ReturnType<typeof quiz> | null = null) =>
  matchParsedMenuWines(wines, cellar, 'taste_first', prior)

/** Average 7 for red and 8 for white, with a Malbec and a Riesling both rated 8. */
const likesWhite = [bottle('Red', 'Malbec', 8), bottle('Red', 'Merlot', 6), bottle('White', 'Riesling', 8), bottle('White', 'Chardonnay', 8)]
const likesRed = [bottle('Red', 'Malbec', 8), bottle('Red', 'Merlot', 8), bottle('White', 'Riesling', 8), bottle('White', 'Chardonnay', 6)]
const LEVEL = [wine('Hill Malbec', 'Red'), wine('Hill Riesling', 'White')]

test('a tie goes to the colour the person rates higher, whatever the menu prints first', () => {
  for (const list of [LEVEL, [...LEVEL].reverse()]) {
    const white = rank(list, likesWhite)
    assert.equal(white[0]!.score, white[1]!.score, 'the case needs a tie')
    assert.deepEqual(picks(white), ['Hill Riesling'])
    assert.deepEqual(picks(rank(list, likesRed)), ['Hill Malbec'])
  }
})

test('without ratings of both colours the quiz decides, and without either the step is skipped', () => {
  const reds = [bottle('Red', 'Merlot', 9)]
  assert.equal(tiePreference(reds, 'taste_first', quiz({ types: ['White'] })).type, 'White')
  assert.equal(tiePreference([], 'taste_first', quiz({ types: ['Red', 'Sparkling'] })).type, 'Red')
  assert.equal(tiePreference(likesWhite, 'taste_first', quiz({ types: ['Red'] })).type, 'White', 'ratings beat the quiz')
  for (const prior of [null, quiz({ types: ['Red', 'White'] }), quiz({ types: ['Rosé'] }), quiz({ types: ['new'], bubbles: 'love' })]) {
    assert.equal(tiePreference(reds, 'taste_first', prior).type, null)
  }
  const even = [bottle('Red', 'Merlot', 7), bottle('White', 'Chardonnay', 7)]
  assert.equal(tiePreference(even, 'taste_first', quiz({ types: ['Red'] })).type, 'Red', 'level ratings leave it to the quiz')
})

test('rosé, sparkling and an unknown colour lose to the preferred colour and tie with the other one', () => {
  const cellar = [...likesRed, bottle('Rosé', 'Grenache', 8), bottle('Sparkling', 'Champagne', 8)]
  const [white, fizz, red] = [wine('Hill Riesling Trocken', 'White'), wine('Hill Champagne', 'Sparkling'), wine('Hill Malbec', 'Red')]
  assert.deepEqual(picks(rank([white, fizz, red], cellar)), ['Hill Malbec'])
  assert.deepEqual(picks(rank([white, fizz], cellar)), ['Hill Riesling Trocken', 'Hill Champagne'])
})

test('then dry or sweet decides, among wines of the same colour', () => {
  // Both white grapes 7, so a menu Riesling and Chardonnay tie. The Sauternes says sweet or not.
  const cellar = (sweet: number) => [bottle('White', 'Riesling', 7), bottle('White', 'Chardonnay', 7), bottle('Dessert', 'Sauternes', sweet)]
  const list = [wine('Hill Chardonnay', 'White'), wine('Hill Riesling', 'White')]
  for (const wines of [list, [...list].reverse()]) {
    assert.deepEqual(picks(rank(wines, cellar(9))), ['Hill Riesling'])
    assert.deepEqual(picks(rank(wines, cellar(4))), ['Hill Chardonnay'])
  }
  // The menu's own words beat what the grape is usually like.
  assert.deepEqual(picks(rank([wine('Hill Riesling', 'White'), wine('Hill Riesling Trocken', 'White')], cellar(4))), ['Hill Riesling Trocken'])
})

test('without both dry and sweet ratings, the quiz answer on sweetness decides', () => {
  const dry = [bottle('White', 'Chardonnay', 7)]
  for (const [sweetness, taste] of [['dry', 'dry'], ['fruity', 'dry'], ['touch', 'sweet'], ['sweet', 'sweet'], ['unsure', null]] as const) {
    assert.equal(tiePreference(dry, 'taste_first', quiz({ sweetness })).taste, taste, sweetness)
  }
  assert.equal(tiePreference([...dry, bottle('Dessert', 'Sauternes', 9)], 'taste_first', quiz({ sweetness: 'dry' })).taste, 'sweet')
  // Their own slider beats what the grape is usually like.
  const own = bottle('White', 'Riesling', 9, { taste: { sweetness: 5 }, tasteSource: 'custom' })
  assert.equal(tiePreference([own, bottle('White', 'Moscato', 5)], 'taste_first', null).taste, 'dry')
})

test('what counts as sweet', () => {
  const cases: [string, Wine['type'] | null, string, string | null][] = [
    ['Yquem', 'Dessert', 'sauternes', 'sweet'], ['Dr. Loosen Riesling', 'White', 'riesling', 'sweet'],
    ['Dr. Loosen Riesling Spätlese', 'White', 'riesling', 'sweet'], ['Keller Riesling Spätlese Trocken', 'White', 'riesling', 'dry'],
    ['Huet Vouvray Demi-Sec', 'White', 'vouvray', 'sweet'], ['Huet Vouvray Sec', 'White', 'vouvray', 'dry'],
    ['Lustau Fino', 'Fortified', 'fino', 'dry'], ['Taylor Tawny Port', 'Fortified', 'port', 'sweet'],
    ['Dry Creek Vineyard Late Harvest', 'Dessert', 'late harvest', 'sweet'], ['Opus One', 'Red', '', 'dry'], ['Opus One', null, '', null],
  ]
  for (const [name, type, basis, expected] of cases) assert.equal(menuSweetness(name, type, basis), expected, name)
})

test('wines still level are all Top pick, and nothing below them is', () => {
  const list = [wine('Opus One'), wine('Hill White', 'White'), wine('First Red', 'Red'), wine('Second Red', 'Red'), wine('Third Red', 'Red')]
  const matches = rank(list, [], quiz({ types: ['Red'], sweetness: 'dry', coffee: 'black' }))
  assert.deepEqual(picks(matches), ['First Red', 'Second Red', 'Third Red'], 'in the order they were read')
  assert.deepEqual(names(matches).slice(3), ['Hill White', 'Opus One'])
})

test('a stand-in is never Top pick, even beside a real 50', () => {
  // A white averaging 6 is a real 50: 6 x 7.5 + 5.
  const matches = rank([wine('Opus One'), wine('Porter Creek', 'White')], [bottle('White', '', 6)])
  assert.deepEqual(matches.map((m) => [m.scanned.name, m.score, m.fallback ?? false]), [['Porter Creek', 50, false], ['Opus One', 50, true]])
  assert.deepEqual(picks(matches), ['Porter Creek'])
})

test('ties lower down, a new score and an added shelf photo follow the same order', () => {
  const [malbec, riesling] = LEVEL as [ParsedMenuWine, ParsedMenuWine]
  const top = wine('Best Merlot', 'Red')
  const cellar = [bottle('Red', 'Merlot', 9.5), bottle('Red', 'Malbec', 7), bottle('White', 'Riesling', 7), bottle('White', 'Chardonnay', 10)]
  const ordered = ['Best Merlot', 'Hill Riesling', 'Hill Malbec']
  assert.deepEqual(names(rank([malbec, riesling, top], cellar)), ordered)
  assert.deepEqual(names(rescoreMenuMatches(rank([malbec, riesling, top], []), cellar, 'taste_first', null)), ordered)
  assert.deepEqual(names(mergeMenuMatches(rank([malbec, top], cellar), rank([riesling], cellar))), ordered)
})
