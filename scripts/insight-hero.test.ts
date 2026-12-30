import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import type { Wine } from '../src/types'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

const prices = await server.ssrLoadModule('/src/lib/winePrice.ts')
const hero = await server.ssrLoadModule('/src/lib/insightHero.ts')
const leaders = await server.ssrLoadModule('/src/lib/insightsLeaders.ts')
const ranking = await server.ssrLoadModule('/src/lib/ranking.ts')

test.after(async () => {
  await server.close()
})

function wine(partial: Partial<Wine> & Pick<Wine, 'id' | 'name'>): Wine {
  return ranking.normalizeWine({
    type: 'Red',
    ratingEnjoyment: 7,
    ratingScale: 10,
    ...partial,
  })
}

test('a single legacy price is kept as the bottle price', () => {
  const resolved = prices.resolveWinePrices({ price: 32 })
  assert.equal(resolved.bottlePrice, 32)
  assert.equal(resolved.glassPrice, null)
  assert.equal(resolved.price, 32)
  assert.equal(prices.formatWinePriceSummary({ price: 32 }), '$32 bottle')
})

test('glass and bottle stay separate, and sort uses the bottle', () => {
  const resolved = prices.resolveWinePrices({ glassPrice: 14, bottlePrice: 48, price: 14 })
  assert.equal(resolved.glassPrice, 14)
  assert.equal(resolved.bottlePrice, 48)
  assert.equal(resolved.price, 48)
  assert.equal(
    prices.formatWinePriceSummary({ glassPrice: 14, bottlePrice: 48 }),
    '$14 glass · $48 bottle',
  )
})

test('a glass-only price is not promoted to a bottle', () => {
  const resolved = prices.resolveWinePrices({ glassPrice: 16, price: 16 })
  assert.equal(resolved.glassPrice, 16)
  assert.equal(resolved.bottlePrice, null)
  assert.equal(resolved.price, 16)
  assert.equal(prices.formatWinePriceSummary(resolved), '$16 glass')
})

test('a different legacy price next to a glass is the bottle', () => {
  const resolved = prices.resolveWinePrices({ glassPrice: 14, price: 42 })
  assert.equal(resolved.glassPrice, 14)
  assert.equal(resolved.bottlePrice, 42)
})

test('every bottle-price range shows an average, including a single bottle', () => {
  const wines = [
    wine({ id: 'a', name: 'A', price: 30, ratingEnjoyment: 8 }),
    wine({ id: 'b', name: 'B', glassPrice: 12, ratingEnjoyment: 10 }),
  ]
  const bands = hero.bottlePriceBands(wines)
  assert.deepEqual(
    bands.map((band: { label: string }) => band.label),
    ['Under $15', '$15–25', '$25–40', '$40–75', '$75+'],
  )
  const mid = bands.find((band: { label: string }) => band.label === '$25–40')
  assert.equal(mid.count, 1)
  assert.equal(mid.avg, 8)
  assert.equal(bands.filter((band: { count: number }) => band.count === 0).length, 4)
  assert.equal(bands.find((band: { label: string }) => band.label === 'Under $15').count, 0)
})

const priced = (rows: [number, number][]) =>
  hero.bottlePriceBands(
    rows.map(([price, ratingEnjoyment], i) => wine({ id: String(i), name: String(i), bottlePrice: price, ratingEnjoyment })),
  )

test('favorites and wines opened again are counted, and left out while there are none', () => {
  assert.equal(hero.cellarCounts([wine({ id: 'a', name: 'A' })]), '')
  assert.equal(
    hero.cellarCounts([
      wine({ id: 'a', name: 'A', ratingBuyAgain: 5 }),
      wine({ id: 'b', name: 'B', pours: [{ triedOn: '2026-11-01' }] }),
    ]),
    '1 favorite, 1 opened again',
  )
})

test('sweet spot is the cheapest range within half a point of the best', () => {
  const spot = hero.bottleSweetSpot(priced([[18, 6], [20, 6], [22, 6], [28, 8.5], [30, 8.5], [34, 8.5], [90, 9], [95, 9], [99, 9]]))
  assert.equal(spot.band.label, '$25–40')
  assert.equal(spot.best.label, '$75+')
})

test('the priciest range is never the sweet spot', () => {
  assert.equal(hero.bottleSweetSpot(priced([[18, 6], [20, 6], [22, 6], [90, 9], [95, 9], [99, 9]])), null)
})

test('a range with two wines is not compared', () => {
  assert.equal(hero.bottleSweetSpot(priced([[18, 6], [20, 6], [22, 6], [90, 9], [95, 9]])), null)
})

test('no sweet spot while a range with a wine or two scores higher', () => {
  assert.equal(hero.bottleSweetSpot(priced([[18, 8], [20, 8], [22, 8], [28, 7], [30, 7], [34, 7], [90, 9.5], [95, 9.5]])), null)
  assert.equal(hero.bottleSweetSpot(priced([[18, 8], [20, 8], [22, 8], [28, 9.5], [30, 9.5], [80, 8.5], [90, 8.5], [95, 8.5]])), null)
})

test('no best type while one with fewer wines averages higher', () => {
  const rows = [{ label: 'Red', rated: 3, avg: 8 }, { label: 'White', rated: 3, avg: 7 }, { label: 'Sparkling', rated: 2, avg: 9.5 }]
  assert.equal(hero.likedTypes(rows), null)
})

test('a favorite type is named only when two types have three scored wines', () => {
  const type = (label: string, rated: number, avg: number) => ({ label, rated, avg })
  assert.equal(hero.likedTypes([type('Red', 9, 8), type('White', 2, 9)]), null)
  assert.equal(hero.likedTypes([type('Red', 3, 9), type('White', 3, 7)]), 'You like reds best')
  assert.equal(hero.likedTypes([type('Red', 3, 8), type('White', 3, 8.2)]), 'You like whites and reds alike')
  assert.equal(hero.likedTypes([type('Red', 3, 8), type('White', 3, 8), type('Rosé', 3, 8)]), 'You like several types about the same')
})

test('scores are counted on whole numbers, ties are both peaks, unrated wines stay out', () => {
  const scores = [8, 8.25, 9, 9, 0.25, 0]
  const spread = hero.scoreSpread(scores.map((ratingEnjoyment, i) => wine({ id: String(i), name: String(i), ratingEnjoyment })), 'balanced')
  assert.equal(spread.rated, 5)
  assert.deepEqual(spread.counts, [1, 0, 0, 0, 0, 0, 0, 2, 2, 0])
  assert.deepEqual(spread.peaks, [8, 9])
})

test('best value ignores a cheap glass when the cellar has bottle prices', () => {
  const wines = [
    wine({ id: 'glass', name: 'House pour', glassPrice: 11, ratingEnjoyment: 9 }),
    wine({ id: 'deal', name: 'Weeknight red', bottlePrice: 22, ratingEnjoyment: 8 }),
    wine({ id: 'spend', name: 'Celebration', bottlePrice: 80, ratingEnjoyment: 8.5 }),
  ]
  const [best] = leaders.topInsightWines(wines, 'value', 'balanced', 1)
  assert.equal(best.name, 'Weeknight red')
  assert.equal(leaders.formatInsightWinePrice(best, 'value'), '$22 bottle')
})

test('biggest splurge can be a glass when that pour cost more', () => {
  const wines = [
    wine({ id: 'glass', name: 'Rare pour', glassPrice: 45, ratingEnjoyment: 9 }),
    wine({ id: 'bottle', name: 'Table red', bottlePrice: 30, ratingEnjoyment: 7 }),
  ]
  const [splurge] = leaders.topInsightWines(wines, 'splurge', 'balanced', 1)
  assert.equal(splurge.name, 'Rare pour')
  assert.equal(leaders.formatInsightWinePrice(splurge, 'splurge'), '$45 glass')
})

test('biggest splurge gives the price alone while the wine has no score (#939)', () => {
  const label = (partial: Partial<Wine>) => leaders.splurgeLabel(wine({ id: 'a', name: 'A', bottlePrice: 140, ...partial }), 'balanced')
  assert.equal(label({ ratingEnjoyment: 0 }), '$140 bottle')
  assert.equal(label({ ratingEnjoyment: 0, ratingValue: 8 }), '$140 bottle')
  assert.equal(label({ ratingEnjoyment: 9.25 }), '$140 bottle, 9.25/10')
})
