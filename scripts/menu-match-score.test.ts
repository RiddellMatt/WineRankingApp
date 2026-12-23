import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isUnranked, matchMenu, matchParsedMenuWines, mergeMenuMatches, rescoreMenuMatches,
  type MenuMatch, type ParsedMenuWine,
} from '../src/menuMatch.ts'
import { predictScore } from '../src/lib/predictScore.ts'
import { buildTastePrior, type TastePrior } from '../src/lib/tasteQuiz.ts'
import { menuMatchToTriedDraft, menuScoreWords } from '../src/lib/wishlist.ts'
import type { Wine } from '../src/types.ts'

// A wine's known type reaches its match score (#537, criterion 5).

const redLover = buildTastePrior(
  { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: { riesling: 'no' }, explore: 'mix' }, 1)
const whiteLover = buildTastePrior(
  { types: ['White'], sweetness: 'dry', coffee: 'sweet', zest: 'zesty', texture: 'skim', explore: 'mix' }, 1)
const bottle = (name: string, fields: Partial<Wine>, rating: number): Wine =>
  ({
    id: name, name, winery: '', vintage: 2019, type: 'Red', varietal: '', region: '', price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1, ...fields,
  }) as unknown as Wine
const wine = (name: string, fields: Partial<ParsedMenuWine> = {}): ParsedMenuWine => ({ vintage: '2020', name, price: '$60', ...fields })
const list = (wines: ParsedMenuWine[], prior: TastePrior | null, cellar: Wine[] = []) => matchParsedMenuWines(wines, cellar, 'taste_first', prior)
const one = (w: ParsedMenuWine, prior: TastePrior | null, cellar: Wine[] = []) => list([w], prior, cellar)[0]!
/** The likely score the card shows, as `MenuScan` asks for it. */
const likely = (m: MenuMatch, prior: TastePrior | null, cellar: Wine[] = []) =>
  predictScore({ ...menuMatchToTriedDraft(m), ...menuScoreWords(m) }, cellar, 'taste_first', prior, null)

test('with a quiz, a type from a place, a heading or the AI scan gives a real score', () => {
  const typed = [wine('Sancerre'), wine('Domaine Roulot', { type: 'White' }), wine('Opus One', { type: 'Red' }), wine('Kistler', { description: 'Sonoma · White' })]
  for (const w of typed) {
    assert.equal(one(w, whiteLover).fallback, undefined, w.name)
    assert.equal(one(w, null).fallback, true, `${w.name}, no quiz and no ratings`)
  }
  assert.ok(one(typed[1]!, whiteLover).score > one(typed[2]!, whiteLover).score)
  assert.ok(one(typed[1]!, redLover).score < one(typed[2]!, redLover).score)
})

test('the basic scan heading reaches the score too', () => {
  const scored = matchMenu('WHITE WINES\n2021 Domaine Roulot 90\nRED WINES\n2019 Opus One 450', [], 'taste_first', redLover)
  assert.match(scored[0]!.line, /Opus One/)
  assert.ok(scored.every((m) => !m.fallback))
})

test('a wine of unknown type stays at the stand-in 50', () => {
  for (const w of [wine('Opus One'), wine('Opus One', { type: null }), wine('Opus One', { type: 'Rouge' }), wine('Rioja Reserva')]) {
    const m = one(w, redLover)
    assert.deepEqual([m.score, m.fallback], [50, true], w.name)
  }
})

test('with no quiz, ratings of a type score a wine known only by type, and never another type', () => {
  const cellar = [bottle('A', { type: 'White', varietal: 'Riesling' }, 8)]
  const white = one(wine('Sancerre'), null, cellar)
  assert.deepEqual([white.score, white.reasons], [65, ['You average 8.0/10 on White wines']])
  assert.equal(one(wine('Barolo'), null, cellar).fallback, true)
})

test('the grape and region the AI scan returns count, not only the printed name', () => {
  const malbec = [bottle('A', { varietal: 'Malbec' }, 9)]
  assert.deepEqual(one(wine('Catena Alta', { type: 'Red', varietal: 'Malbec' }), null, malbec).reasons, ['You rated a Malbec 9/10'])
  const rioja = [bottle('B', { type: 'White', region: 'Rioja' }, 9)]
  assert.ok(one(wine('Imperial', { type: 'Red', region: 'Rioja' }), null, rioja).reasons.some((r) => r.startsWith('You loved B from Rioja')))
})

test('a rosé made from a red grape is scored as a rosé', () => {
  const rose = one(wine('Domaine Tempier, Mourvèdre', { type: 'Rosé' }), redLover)
  assert.equal(rose.score, one(wine('Domaine Tempier', { type: 'Rosé' }), redLover).score)
  assert.notEqual(rose.score, one(wine('Domaine Tempier, Mourvèdre', { type: 'Red' }), redLover).score)
})

test('a stand-in 50 comes after every real score, so it is never the top pick', () => {
  const wines = [wine('Opus One'), wine('Stone Harbor Riesling'), wine('Dominus')]
  const scored = list(wines, redLover)
  assert.ok(scored[0]!.score < 50, 'the case needs a real score under 50')
  assert.match(scored[0]!.line, /Riesling/)
  assert.deepEqual(scored.map((m) => m.fallback ?? false), [false, true, true])
  assert.deepEqual(scored.slice(1).map((m) => m.scanned.name), ['Opus One', 'Dominus'], 'in the order they were read')
  assert.deepEqual(rescoreMenuMatches(list(wines, null), [], 'taste_first', redLover), scored)
})

test('added shelf photos keep the stand-ins last', () => {
  const merged = mergeMenuMatches(list([wine('Opus One')], redLover), list([wine('Stone Harbor Riesling')], redLover))
  assert.deepEqual(merged.map((m) => m.scanned.name), ['Stone Harbor Riesling', 'Opus One'])
  assert.equal(isUnranked(merged), false)
})

test('the match and the likely score on one card say the same about a new wine', () => {
  const wines = [
    wine('Sancerre'), wine('Porter Creek', { type: 'White' }), wine('Domaine Tempier, Mourvèdre', { type: 'Rosé' }),
    wine('Catena Alta', { type: 'Red', varietal: 'Malbec' }), wine('Krug, Brut Rosé'), wine('Barolo'), wine('Hill Riesling'),
  ]
  // An "in between" explorer gets no nudge, so the match is the likely score times 9, plus 5.
  for (const prior of [redLover, whiteLover]) {
    for (const m of list(wines, prior)) assert.equal(m.score, Math.round(likely(m, prior)!.score * 9 + 5), m.line)
  }
})

test('who sees a likely score, and who sees the locked one, does not depend on the match', () => {
  const [a, b, c] = [bottle('A', {}, 8), bottle('B', { type: 'White' }, 6), bottle('C', {}, 7)]
  const typed = one(wine('Sancerre'), whiteLover, [a!, b!])
  const unknown = one(wine('Opus One'), whiteLover, [a!, b!])
  // Free, quiz done, under 3 rated: open when the type is known, absent when it isn't.
  assert.equal(likely(typed, whiteLover, [a!, b!])!.fromQuiz, true)
  assert.equal(likely(unknown, whiteLover, [a!, b!]), null)
  // From 3 rated it rests on the ratings, so a free account sees the lock on every card.
  for (const m of [typed, unknown]) assert.equal(likely(m, whiteLover, [a!, b!, c!])!.fromQuiz, false)
  // No quiz and under 3 rated: nothing.
  assert.equal(likely(typed, null, [a!, b!]), null)
})
