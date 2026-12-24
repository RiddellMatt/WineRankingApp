import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isUnranked, matchMenu, matchParsedMenuWines, menuCard, mergeMenuMatches, rankedSince,
  type MenuMatch, type ParsedMenuWine,
} from '../src/menuMatch.ts'
import { menuMatchShareInput } from '../src/lib/menuShare.ts'
import { buildTastePrior, type TastePrior } from '../src/lib/tasteQuiz.ts'
import type { Wine } from '../src/types.ts'

// What each result card shows, given the rest of the list (#565).

const lovesMalbec = buildTastePrior(
  { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: { malbec: 'love' }, explore: 'mix' }, 1)
const bottle = (name: string, varietal: string, rating: number, fields: Partial<Wine> = {}): Wine =>
  ({
    id: name, name, winery: '', vintage: 2019, type: 'Red', varietal, region: '', price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1, ...fields,
  }) as unknown as Wine
const wine = (name: string): ParsedMenuWine => ({ vintage: '2020', name, price: '$60' })
const list = (names: string[], cellar: Wine[] = [], prior: TastePrior | null = null) =>
  matchParsedMenuWines(names.map(wine), cellar, 'taste_first', prior)
const cards = (matches: MenuMatch[]) => matches.map((_, i) => menuCard(matches, i))
const topPicks = (matches: MenuMatch[]) => cards(matches).map((c) => c.topPick)
const shares = (matches: MenuMatch[]) => cards(matches).map((c) => c.canShare)
const first = (n: number) => Array.from({ length: n }, (_, i) => i === 0)
const none = (n: number) => Array.from({ length: n }, () => false)

const malbec = [bottle('A', 'Malbec', 8)]

test('a clear leader is the top pick', () => {
  const matches = list(['Hill Merlot', 'Orchard Bend Malbec'], malbec)
  assert.match(matches[0].line, /Malbec/)
  assert.ok(matches[0].score > matches[1].score)
  assert.deepEqual(topPicks(matches), first(2))
  assert.deepEqual(shares(matches), first(2))
})

test('a tie at the top has no top pick, and the first card can still be shared', () => {
  const matches = list(['Orchard Bend Malbec', 'Hill Merlot', 'Second Malbec'], malbec)
  assert.equal(matches[0].score, matches[1].score)
  assert.deepEqual(topPicks(matches), none(3))
  assert.deepEqual(shares(matches), first(3))
  const share = menuMatchShareInput(matches[0])
  assert.equal(share.scoreLabel, `${matches[0].score} match`)
  assert.doesNotMatch(JSON.stringify(share), /top pick/i)
})

test('two wines at 100%, whatever they had before the cap, and one wine listed twice, are ties', () => {
  // 10 x 9 + 5, and 5 more for the loved region: 100. A bottle rated 10 is 100 too.
  const loved = [bottle('Old Favourite', 'Malbec', 10, { region: 'Mendoza' })]
  const capped = list(['Mendoza Malbec', 'Old Favourite'], loved)
  assert.deepEqual(capped.map((m) => m.score), [100, 100])
  assert.deepEqual(topPicks(capped), none(2))
  assert.deepEqual(topPicks(list(['Orchard Bend Malbec', 'Orchard Bend Malbec'], malbec)), none(2))
})

test('a tie below the leader does not matter', () => {
  const matches = list(['Hill Merlot', 'Low Barbera', 'Orchard Bend Malbec'], malbec)
  assert.equal(matches[1].score, matches[2].score)
  assert.deepEqual(topPicks(matches), first(3))
})

test('one scored wine leads, alone or among unknown wines, even under or at 50', () => {
  assert.deepEqual(topPicks(list(['Orchard Bend Malbec'], malbec)), [true])
  for (const rating of [3, 5]) {
    const matches = list(['House Pour', 'Orchard Bend Malbec', 'Opus One'], [bottle('A', 'Malbec', rating)])
    assert.equal(matches[0].score, rating * 9 + 5)
    assert.deepEqual(topPicks(matches), first(3))
    assert.deepEqual(cards(matches).map((c) => c.unknown), [false, true, true])
    assert.deepEqual(shares(matches), first(3))
    assert.deepEqual(matches.slice(1).map((m) => m.wineName), ['House Pour', 'Opus One'], 'in the order read')
  }
})

test('a real 50 is a scored wine like any other', () => {
  const matches = list(['House Pour', 'Orchard Bend Malbec'], [bottle('A', 'Malbec', 5)])
  assert.equal(matches[0].score, 50)
  assert.equal(menuCard(matches, 0).unknown, false)
})

test('an unknown wine on a ranked list gives no stand-in reason, and keeps what the cellar knows', () => {
  const cellar = [...malbec, bottle('Old Syrah', 'Syrah', 0), bottle('Casa Alta', '', 0)]
  // The rated red says nothing about a white, or about a wine whose type is not known.
  const names = ['Orchard Bend Malbec', 'Opus One', 'Hill House Sauvignon Blanc', 'Casa Alta']
  const matches = list(names, cellar)
  const by = (name: string) => matches.findIndex((m) => m.wineName === name)
  assert.deepEqual(matches[by('Opus One')].reasons, ['New territory for your cellar'], 'still on the match')
  assert.match(matches[by('Hill House Sauvignon Blanc')].reasons.join(), /^No Sauvignon Blanc in your cellar yet/)
  for (const name of ['Opus One', 'Hill House Sauvignon Blanc']) {
    assert.deepEqual([menuCard(matches, by(name)).unknown, menuCard(matches, by(name)).reasons], [true, []], name)
  }
  const kept = menuCard(matches, by('Casa Alta'))
  assert.equal(kept.unknown, true)
  assert.deepEqual(kept.reasons, ['In your cellar — the 2019, not rated yet'])
})

test('"You haven\'t rated a X yet" goes too', () => {
  const cellar = [...malbec, bottle('Old Riesling', 'Riesling', 0, { type: 'White' })]
  const matches = list(['Orchard Bend Malbec', 'Stone Harbor Riesling'], cellar)
  assert.deepEqual(matches[1].reasons, ["You haven't rated a Riesling yet"])
  assert.deepEqual(menuCard(matches, 1).reasons, [])
})

test('a list of unknown wines is unchanged: no line, no badge, no share, and its reasons stay', () => {
  for (const names of [['Opus One'], ['Opus One', 'Hill House Sauvignon Blanc', 'Dominus']]) {
    const matches = list(names)
    assert.equal(isUnranked(matches), true)
    for (const [i, card] of cards(matches).entries()) {
      assert.deepEqual(card, { unknown: false, topPick: false, canShare: false, reasons: matches[i].reasons })
      assert.equal(card.reasons.length, 1)
    }
  }
})

test('an added shelf photo is judged on the merged list', () => {
  const one = list(['Orchard Bend Malbec', 'Hill Merlot'], malbec)
  assert.deepEqual(topPicks(one), first(2))
  const tied = mergeMenuMatches(one, list(['Second Photo Malbec', 'Opus One'], malbec))
  assert.deepEqual(topPicks(tied), none(4))
  assert.deepEqual(shares(tied), first(4))
  assert.deepEqual(cards(tied).map((c) => c.unknown), [false, false, false, true])
  // A first photo of only unknown wines, then one with a scored wine.
  const ranked = mergeMenuMatches(list(['Opus One'], malbec), one)
  assert.deepEqual(cards(ranked).map((c) => c.unknown), [false, false, true])
  assert.deepEqual(topPicks(ranked), first(3))
})

test('the same holds after the quiz, a late cellar, and for the basic scan', () => {
  const names = ['Opus One', 'Orchard Bend Malbec', 'Second Malbec']
  const quizzed = rankedSince(list(names), [], 'taste_first', lovesMalbec)!
  const late = rankedSince(list(names), malbec, 'taste_first', null)!
  const basic = matchMenu('2020 Opus One 60\n2020 Orchard Bend Malbec 60\n2020 Second Malbec 60', malbec, 'taste_first', null)
  for (const matches of [quizzed, late, basic]) {
    assert.deepEqual(topPicks(matches), none(3))
    assert.deepEqual(shares(matches), first(3))
    assert.deepEqual(cards(matches).map((c) => c.unknown), [false, false, true])
    assert.deepEqual(menuCard(matches, 2).reasons, [])
  }
})
