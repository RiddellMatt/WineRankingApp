// The words of a scan result (#1017), and that its guess is the one the form gives (#960).
import assert from 'node:assert/strict'
import test from 'node:test'
import { likelyBasis, matchNote, menuName, priceLines, reasonsOnce, rowReason, strongestFirst, tieNote } from '../src/lib/menuCardText.ts'
import { caughtUp, menuPrediction, updateOffered, withPhoto, type ScoreBasis } from '../src/lib/menuResults.ts'
import { predictScore, type ScorePrediction } from '../src/lib/predictScore.ts'
import { formatScore } from '../src/lib/scoreScale.ts'
import { menuCard, type ParsedMenuWine } from '../src/menuMatch.ts'
import { menuMatchToTriedDraft } from '../src/lib/wishlist.ts'
import type { Wine } from '../src/types.ts'

const PREF = 'taste_first'
const bottle = (name: string, varietal: string, rating: number, type = 'Red', region = ''): Wine =>
  ({
    id: name, name, winery: '', vintage: 2019, type, varietal, region, price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1,
  }) as unknown as Wine

test('a winery the name already says is printed once', () => {
  assert.equal(menuName({ line: '2019 Tin Gate Tin Gate Reserve', winery: 'Tin Gate', wineName: 'Tin Gate Reserve', vintage: '2019' }), '2019 Tin Gate Reserve')
  const line = '2019 Tin Gate Reserve'
  assert.equal(menuName({ line, winery: 'Tin Gate', wineName: 'Reserve', vintage: '2019' }), line)
  assert.equal(menuName({ line, winery: '', wineName: 'Tin Gate Reserve', vintage: '2019' }), line)
})

test('a price takes two lines only when the menu names each half, and loses nothing', () => {
  assert.deepEqual(priceLines('$18 glass / $72 bottle'), ['$18 glass', '$72 bottle'])
  for (const price of ['$48', '$17 / $68', 'EUR 17 / EUR 68', '18/72', 'market price']) assert.deepEqual(priceLines(price), [price])
})

test('a reason gets shorter and keeps its facts', () => {
  const cellar = [bottle('A', 'Malbec', 8), bottle('B', 'Merlot', 7), bottle('C', 'Syrah', 6)]
  const say = (reason: string, wines = cellar) => rowReason(reason, wines, PREF)
  assert.equal(say('In your cellar — you rated it 9.5/10'), 'You rated it 9.5/10')
  assert.equal(say('In your cellar — you rated the 2016 9.5/10'), 'You rated the 2016 9.5/10')
  assert.equal(say('In your cellar — not rated yet'), 'In your cellar, not rated yet')
  assert.equal(say('In your cellar — the 2016, not rated yet'), 'The 2016 is in your cellar, not rated yet')
  assert.equal(say('You average 8.2/10 across 4 Malbec wines'), 'Your 4 Malbecs average 8.2/10')
  assert.equal(say('Something new'), 'Something new')
})

test('a type’s average says how many wines it rests on, and never a number that no longer gives it', () => {
  const cellar = [bottle('A', 'Malbec', 8), bottle('B', 'Merlot', 7), bottle('C', 'Syrah', 6)]
  assert.equal(rowReason('You average 7.0/10 on red wines', cellar, PREF), 'Your 3 red wines average 7.0/10')
  assert.equal(rowReason('You average 8.0/10 on red wines', cellar.slice(0, 1), PREF), 'Your one red wine scored 8.0/10')
  assert.equal(rowReason('You average 9.0/10 on red wines', cellar, PREF), 'Your red wines average 9.0/10')
  assert.equal(rowReason('You average 9.0/10 on red wines', [], PREF), 'Your red wines average 9.0/10')
})

test('two reasons about one bottle say so; two bottles stay two reasons', () => {
  const two = ['You rated a Nebbiolo 9.5/10', 'You loved Tin Gate Riserva from Piedmont']
  assert.deepEqual(reasonsOnce(two, [bottle('Tin Gate Riserva', 'Nebbiolo', 9.5)], PREF), [two[0], 'The Nebbiolo you rated was Tin Gate Riserva, from Piedmont'])
  assert.deepEqual(reasonsOnce(two, [bottle('Tin Gate Riserva', 'Barbera', 9.5)], PREF), two)
  assert.deepEqual(reasonsOnce(two, [bottle('Tin Gate Riserva', 'Nebbiolo', 8)], PREF), two)
  assert.deepEqual(reasonsOnce(two.slice(0, 1), [], PREF), two.slice(0, 1))
})

const guess = (basis: string, fromQuiz = false) => ({ score: 7, basis, fromQuiz, alreadyRated: false }) as unknown as ScorePrediction

test('the likely score says it also leans on the overall average, and "that" only for what stands right above it', () => {
  assert.equal(likelyBasis(guess('your 4 Malbecs'), 'Your 4 Malbecs average 8.2/10'), 'Based on that and your overall average')
  assert.equal(likelyBasis(guess('the Nebbiolo you rated'), 'You rated a Nebbiolo 9.5/10'), 'Based on that and your overall average')
  assert.equal(likelyBasis(guess('your 1 red wine'), 'Your one red wine scored 8.0/10'), 'Based on that and your overall average')
  assert.equal(likelyBasis(guess('your 4 Malbecs')), 'Based on your 4 Malbecs and your overall average')
  assert.equal(likelyBasis(guess('your 4 Malbecs'), 'Your 3 red wines average 7.0/10'), 'Based on your 4 Malbecs and your overall average')
  // The average alone isn't said twice, and the quiz isn't called an average.
  assert.equal(likelyBasis(guess('your average across 23 wines')), 'Based on your average across 23 wines')
  assert.equal(likelyBasis(guess('your taste quiz', true)), 'Based on your taste quiz')
})

test('the line above the list says what a match is, and how much it rests on', () => {
  assert.equal(matchNote(23, false), 'Match is how well a wine fits the 23 wines you’ve rated.')
  assert.equal(matchNote(1, false), 'Match is how well a wine fits the 1 wine you’ve rated.')
  assert.equal(matchNote(0, true), 'Match is how well a wine fits your taste quiz.')
  assert.equal(matchNote(5, true), 'Match is how well a wine fits the 5 wines you’ve rated and your taste quiz.')
  assert.equal(matchNote(0, false), null)
})

const list = (...wines: string[]): ParsedMenuWine[] => wines.map((name) => ({ vintage: '2021', name, price: '$40' }))
const basis = (wines: Wine[], cellar: ScoreBasis['cellar'] = 'account'): ScoreBasis => ({ wines, cellar, tastePrior: null, rankingPreference: PREF })

test('a tie is said wherever no wine is the top pick, and nowhere else', () => {
  const cellar = [bottle('Old Malbec', 'Malbec', 9), bottle('Old Merlot', 'Merlot', 6)]
  const cases: [string[], string | null][] = [
    [['Plain Creek Malbec', 'Orchard Bend Malbec', 'Stone Gate Merlot'], 'The first 2 tie.'],
    [['Plain Creek Malbec', 'Orchard Bend Malbec'], 'These all tie.'],
    [['Plain Creek Malbec', 'Stone Gate Merlot'], null],
  ]
  for (const [wines, said] of cases) {
    const { matches } = withPhoto(null, list(...wines), basis(cellar))
    assert.equal(tieNote(matches), said)
    assert.equal(menuCard(matches, 0).topPick, said === null, wines.join())
  }
  assert.equal(tieNote(withPhoto(null, list('House Pour', 'Bin 12'), basis([])).matches), null, 'nothing ranked is no tie')
})

test('a wine there is not enough to match shows the guess the form then shows, whatever else the scan read (#960)', () => {
  const cellar = [
    bottle('Side Cab', 'Cabernet Sauvignon', 9.5, 'Red', 'Napa Valley'), bottle('Side Cab Two', 'Cabernet Sauvignon', 9, 'Red', 'Napa Valley'), bottle('Old Merlot', 'Merlot', 6),
    bottle('Old Riesling', 'Riesling', 6.5, 'White'), bottle('Old Mill Grenache', '', 9.5),
    { ...bottle('Dry Creek Cuvee', '', 9), winery: 'Tin Gate' },
  ]
  const read: Partial<ParsedMenuWine>[] = [
    { name: 'House Pour' },
    // A region, and a grape the name leaves out: the form is given neither. A winery it is given.
    { name: 'Stone Gate Brut Reserve', type: 'Sparkling', region: 'Napa Valley' },
    { name: 'Plain Creek Reserve', varietal: 'Grenache', type: 'Rosé' },
    { name: 'Hill Reserve', description: 'Old vine Grenache', type: 'Rosé' },
    { name: 'Proprietor Blend', winery: 'Tin Gate' },
  ]
  const wines = [...list('Side Cab'), ...read.map((wine) => ({ vintage: '2021', price: '$40', ...wine }) as ParsedMenuWine)]
  const { matches } = withPhoto(null, wines, basis(cellar))
  const unknown = matches.filter((_, i) => menuCard(matches, i).unknown)
  assert.equal(unknown.length, read.length)
  for (const m of unknown) {
    const shown = menuPrediction(m, cellar, PREF, null)!
    const { name, winery, varietal, region, type } = menuMatchToTriedDraft(m)
    const form = predictScore({ name, winery, varietal, region, type }, cellar, PREF, null)!
    assert.deepEqual([formatScore(shown.score), shown.basis], [formatScore(form.score), form.basis], m.line)
  }
})

test('the reason a match rests on goes before "nothing to go on" and "not rated yet"', () => {
  const standIn = 'New territory for your cellar'
  const loved = 'You loved Side Cab from Napa Valley'
  const unrated = 'In your cellar — the 2016, not rated yet'
  assert.deepEqual(strongestFirst([standIn, loved], standIn), [loved, standIn])
  assert.deepEqual(strongestFirst([unrated, 'You average 7.0/10 on Red wines', loved]), ['You average 7.0/10 on Red wines', loved, unrated])
  assert.deepEqual(strongestFirst(['In your cellar — not rated yet']), ['In your cellar — not rated yet'])
})

test('a list says the quiz ranked it only when it did', () => {
  const cellar = [bottle('Old Malbec', 'Malbec', 9)]
  const prior = { version: 1, target: {}, types: { Red: 7 }, grapes: {}, adventure: 0.5, answers: { types: ['Red'], grapes: {} }, completedAt: 1 } as never
  const ranked = withPhoto(null, list('Plain Creek Malbec'), basis(cellar))
  assert.equal(ranked.quiz, false)
  // Taken later, it moves nothing on a ranked list.
  assert.equal(caughtUp(ranked, { ...basis(cellar), tastePrior: prior }, { pro: true, detailsLocked: false }), null)
  assert.equal(withPhoto(null, list('Plain Creek Malbec'), { ...basis(cellar), tastePrior: prior }).quiz, true)
  // Nor does one more shelf photo forget it.
  assert.equal(withPhoto({ ...ranked, quiz: true }, list('Bin 12'), basis(cellar)).quiz, true)
  const unranked = withPhoto(null, list('House Pour'), basis([]))
  assert.equal(caughtUp({ ...unranked, matches: withPhoto(null, list('Plain Creek Malbec'), basis([])).matches }, { ...basis([]), tastePrior: prior }, { pro: true, detailsLocked: false })?.quiz, true)
})

test('a late cellar that changes only such a guess is offered, never slipped in', () => {
  // A Riesling says nothing about this list, whose other wine is one they rated. It moves the average the guess rests on.
  const copy = [bottle('Quiet Harbor Malbec', 'Malbec', 9), bottle('Old Merlot', 'Merlot', 6), bottle('Old Syrah', 'Syrah', 7), bottle('Old Zinfandel', 'Zinfandel', 8), bottle('Old Gamay', 'Gamay', 5)]
  const early = withPhoto(null, list('House Pour', 'Quiet Harbor Malbec'), basis(copy, 'copy'))
  const late = basis([...copy, bottle('Old Riesling', 'Riesling', 2, 'White')])
  const at = early.matches.findIndex((m) => /House Pour/.test(m.line))
  const [before, after] = [early.wines, late.wines].map((wines) => menuPrediction(early.matches[at], wines, PREF, null)!.score)
  assert.notEqual(formatScore(before), formatScore(after), 'the case needs a guess that moves')
  assert.ok(updateOffered(early, late, { pro: true, detailsLocked: false }))
})
