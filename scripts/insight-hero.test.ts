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
const value = await server.ssrLoadModule('/src/lib/valueInsights.ts')
const groups = await server.ssrLoadModule('/src/lib/insightGroups.ts')
const geo = await server.ssrLoadModule('/src/lib/wineGeo.ts')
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

test('every bottle-price range is counted, and only one with two wines is charted', () => {
  const wines = [
    wine({ id: 'a', name: 'A', price: 30, ratingEnjoyment: 8 }),
    wine({ id: 'b', name: 'B', glassPrice: 12, ratingEnjoyment: 10 }),
    wine({ id: 'c', name: 'C', price: 50, ratingEnjoyment: 7 }),
    wine({ id: 'd', name: 'D', price: 60, ratingEnjoyment: 8 }),
  ]
  const bands = hero.bottlePriceBands(wines)
  assert.deepEqual(
    bands.map((band: { label: string; count: number }) => [band.label, band.count]),
    [['Under $15', 0], ['$15–25', 0], ['$25–40', 1], ['$40–75', 2], ['$75+', 0]],
  )
  assert.deepEqual(hero.plottedBands(bands).map((band: { label: string; avg: number }) => [band.label, band.avg]), [['$40–75', 7.5]])
})

const priced = (rows: [number, number][]) =>
  hero.bottlePriceBands(
    rows.map(([price, ratingEnjoyment], i) => wine({ id: String(i), name: String(i), bottlePrice: price, ratingEnjoyment })),
  )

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

test('a range with one wine that scores higher rules out a sweet spot and a best range', () => {
  const rows: [number, number][] = [[18, 8], [20, 8], [22, 8], [28, 7], [30, 7], [34, 7], [90, 9.5]]
  assert.equal(hero.bottleSweetSpot(priced(rows)), null)
  assert.equal(value.priceVerdict(priced(rows)), null)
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

test('a pick says bottle or glass, and gives the price alone while the wine has no score (#939)', () => {
  const label = (partial: Partial<Wine>) => leaders.pickLabel(wine({ id: 'a', name: 'A', bottlePrice: 140, ...partial }), 'splurge', 'balanced')
  assert.equal(label({ ratingEnjoyment: 0 }), '$140 bottle')
  assert.equal(label({ ratingEnjoyment: 0, ratingValue: 8 }), '$140 bottle')
  assert.equal(label({ ratingEnjoyment: 9.25 }), '$140 bottle, you gave it 9.25')
  assert.equal(label({ bottlePrice: null, glassPrice: 14, ratingEnjoyment: 8 }), '$14 glass, you gave it 8')
  assert.equal(label({ ratingEnjoyment: 9, ratingValue: 7 }), '$140 bottle, scored 8 (9 for enjoyment)', 'the cellar score is not the enjoyment')
})

test('a pick that ties says how many are level with it', () => {
  const level = ['a', 'b', 'c'].map((id) => wine({ id, name: id, bottlePrice: 20, ratingEnjoyment: 8 }))
  const dear = wine({ id: 'd', name: 'D', bottlePrice: 80, ratingEnjoyment: 7 })
  assert.equal(leaders.pickTies([...level, dear], 'value', 'balanced'), 2)
  assert.equal(leaders.pickTies([...level, dear], 'splurge', 'balanced'), 0)
})

const sorted = (rows: [string, number, number][], key = 'type') =>
  groups.groupWines(
    rows.flatMap(([label, scored, unscored]) =>
      Array.from({ length: scored + unscored }, (_, i) =>
        wine({ id: `${label}${i}`, name: label, [key]: label, ratingEnjoyment: i < scored ? 8 : 0 }))),
    (w: Wine) => (w as unknown as Record<string, string>)[key],
    'balanced',
  )

test('a group is listed from two scored wines, and the rest are only counted', () => {
  const { groups: types } = sorted([['Red', 3, 0], ['White', 1, 4], ['Rosé', 2, 0], ['Orange', 0, 1], ['Dessert', 1, 0]])
  assert.deepEqual(groups.listedGroups(types).map((g: { label: string }) => g.label), ['Red', 'Rosé'])
  assert.equal(groups.notListed(types, 'type', 'types'), '2 more types with one scored wine each, and 1 with none.')
  // Five wines and one score: in the bar, which goes by wine count, but not in the list.
  assert.deepEqual(groups.typeMix(types), [{ label: 'White', count: 5 }, { label: 'Red', count: 3 }, { label: 'Rosé', count: 2 }, { label: 'Other', count: 2 }])
})

test('equal rows are ordered by wine count, then name', () => {
  const { groups: types } = sorted([['White', 2, 0], ['Red', 2, 0], ['Rosé', 3, 0]])
  assert.deepEqual(types.map((g: { label: string }) => g.label), ['Rosé', 'Red', 'White'])
})

test('"most" needs three wines, strictly more than the next, and a place in the list', () => {
  const most = (rows: [string, number, number][], leftOut = 0) => groups.mostDrunk(sorted(rows).groups, leftOut)
  assert.equal(most([['Red', 3, 0], ['White', 2, 0]]), 'Red')
  assert.equal(most([['Red', 3, 0], ['White', 3, 0]]), null)
  assert.equal(most([['Red', 2, 0], ['White', 1, 0]]), null)
  assert.equal(most([['Red', 1, 4], ['White', 2, 0]]), null, 'five wines and one score: not in the list')
  assert.equal(most([['Red', 3, 0], ['White', 1, 0]], 3), null, 'as many wines have no known country')
})

test('countries come from the region, and wines without one are left out and counted', () => {
  const wines = ['Rioja', 'Ribera del Duero', 'Loire Valley, France', 'Somewhere', ''].map((region, i) => wine({ id: String(i), name: 'x', region }))
  const { groups: countries, leftOut } = groups.groupWines(wines, geo.wineOriginCountry, 'balanced')
  assert.deepEqual(countries.map((g: { label: string; count: number }) => [g.label, g.count]), [['Spain', 2], ['France', 1]])
  assert.equal(leftOut, 2)
})

const spreadOf = (scores: number[]) => hero.scoreSpread(scores.map((ratingEnjoyment, i) => wine({ id: String(i), name: 'x', ratingEnjoyment })), 'balanced')

test('score columns fit seven across: low scores share the first one, and no wine is lost', () => {
  const columns = (scores: number[]) => hero.scoreColumns(spreadOf(scores)).map((c: { from: number; to: number; count: number }) => [c.from, c.to, c.count])
  assert.deepEqual(columns([8, 9]), [[6, 6, 0], [7, 7, 0], [8, 8, 1], [9, 9, 1], [10, 10, 0]])
  assert.deepEqual(columns([4, 9]).map(([from]: number[]) => from), [4, 5, 6, 7, 8, 9, 10])
  const wide = columns([1, 2, 4, 5, 9])
  assert.deepEqual([wide.length, wide[0]], [7, [1, 4, 3]])
})

test('a headline names a score only from three wines on it, and never under a taller shared column', () => {
  assert.deepEqual(hero.namedPeaks(spreadOf([8, 8, 8, 9, 7])), [8])
  assert.deepEqual(hero.namedPeaks(spreadOf([8, 8, 6, 9, 7])), [])
  assert.deepEqual(hero.namedPeaks(spreadOf([8, 8, 8, 1, 2, 3])), [])
})

test('a smaller type level with the best, or within 0.3 below, blocks "best"', () => {
  const row = (label: string, rated: number, avg: number) => ({ label, rated, avg })
  const reds = (avg: number, ...others: ReturnType<typeof row>[]) =>
    hero.bestType([row('Red', 3, avg), row('White', 3, 7), ...others])?.label ?? null
  assert.equal(reds(9, row('Rosé', 2, 9)), null)
  assert.equal(reds(8.5, row('Rosé', 2, 8.25)), null)
  assert.equal(reds(8.5, row('Rosé', 2, 8.2)), 'Red')
})

test('wines of unknown country or grape could all be the runner-up\'s', () => {
  const sorted = (first: number, second: number) =>
    groups.groupWines(
      [['A', first], ['B', second]].flatMap(([label, n]) =>
        Array.from({ length: n as number }, (_, i) => wine({ id: `${label}${i}`, name: 'w', varietal: label as string }))),
      (w: Wine) => w.varietal,
      'balanced',
    ).groups
  assert.equal(groups.mostDrunk(sorted(5, 3), 2), null)
  assert.equal(groups.mostDrunk(sorted(6, 3), 2), 'A')
})

test('a US state is the United States on Stats, and nowhere else', () => {
  const country = (region: string) => groups.statsCountry({ region })
  for (const region of ['California', ' washington ', 'Oregon', 'New York', 'Texas', 'Virginia', 'Walla Walla, Washington', 'Michigan']) {
    assert.equal(country(region), 'United States', region)
  }
  assert.equal(country('Georgia'), 'Georgia')
  for (const region of ['Baja California', 'Baja California, Mexico', 'California Road']) assert.equal(country(region), null, region)
  assert.equal(geo.wineOriginCountry({ region: 'California' }), null)
})

test('grapes group whatever their capitals and outer spaces, under the usual spelling', () => {
  const rows = ['pinot noir', 'Pinot Noir ', 'Pinot Noir', ' PINOT NOIR', 'merlot', 'Merlot']
  const { groups: grapes } = groups.groupWines(
    rows.map((varietal, i) => wine({ id: String(i), name: 'w', varietal })),
    (w: Wine) => w.varietal,
    'balanced',
  )
  assert.deepEqual(grapes.map((g: { label: string; count: number }) => [g.label, g.count]), [['Pinot Noir', 4], ['Merlot', 2]])
})

test('a price range counts its unscored bottles apart', () => {
  const bands = hero.bottlePriceBands([wine({ id: 'a', name: 'a', bottlePrice: 20, ratingEnjoyment: 0 })])
  assert.deepEqual([bands[1].count, bands[1].unscored, bands[1].avg], [0, 1, null])
})
