import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const recapLib = await server.ssrLoadModule('/src/lib/yearInWine.ts')
const card = await server.ssrLoadModule('/src/lib/yearInWineCard.ts')

test.after(async () => {
  await server.close()
})

let id = 0
const wine = (name: string, score: number, triedOn: string | null, extra: Record<string, unknown> = {}) => ({
  id: String(++id), name, winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
  ratingEnjoyment: score, ratingValue: null, rating: score, notes: '', purchasedAt: '',
  price: null, taste: {}, triedOn, addedAt: Date.UTC(2026, 0, 1) + id, ...extra,
})

const cellar = [
  // Last year: Malbec and Napa are not new this year.
  wine('Old Malbec', 6, '2025-05-01', { varietal: 'Malbec', region: 'Mendoza, Argentina' }),
  wine('Catena Malbec', 9, '2026-03-14', {
    varietal: 'Malbec', region: 'Mendoza, Argentina', purchasedAt: 'Bistro, Toronto, Ontario',
    bottlePrice: 22, withFriendIds: ['f1'],
  }),
  wine('Sancerre', 7.5, '2026-06-02', {
    varietal: 'Sauvignon Blanc', type: 'White', region: 'Loire, France', bottlePrice: 35,
    withFriendIds: ['f1', 'f2'], pours: [{ triedOn: '2026-06-20' }, { triedOn: null }],
  }),
  wine('Barolo', 8, '2026-06-28', { varietal: 'Nebbiolo', region: 'Piedmont, Italy', bottlePrice: 80 }),
  wine('Cheap Pinot', 5, '2026-11-02', { varietal: 'Pinot Noir', bottlePrice: 12 }),
  wine('Wishlist bottle', 0, null, { status: 'wishlist' }),
  // Repoured this year, first tasted last year.
  wine('Napa Cab', 7, '2025-09-09', { varietal: 'Cabernet Sauvignon', pours: [{ triedOn: '2026-06-05' }] }),
]

const friends = new Map([['f1', 'Sam'], ['f2', 'Alex']])
const recap = recapLib.buildYearInWine(cellar, 2026, 'taste_first', friends)

test('counts every tasting in the year, including later pours', () => {
  // Catena, Sancerre ×2 (undated pour left out), Barolo, Cheap Pinot, Napa pour.
  assert.equal(recap.tastings, 6)
  assert.equal(recap.wines, 5)
  assert.equal(recap.newWines, 4)
})

test('ranks the favorites', () => {
  assert.deepEqual(recap.topWines.map((r: { wine: { name: string } }) => r.wine.name), ['Catena Malbec', 'Barolo', 'Sancerre'])
})

test('new grapes leave out ones tasted in earlier years', () => {
  assert.ok(recap.newGrapes.includes('Nebbiolo'))
  assert.ok(!recap.newGrapes.includes('Malbec'))
  assert.ok(!recap.newGrapes.includes('Cabernet Sauvignon'))
})

test('countries, places and the friend they drank with most', () => {
  assert.deepEqual(recap.countries.map((c: { label: string }) => c.label).sort(), ['Argentina', 'France', 'Italy'])
  assert.equal(recap.topFriend.name, 'Sam')
  assert.equal(recap.topFriend.count, 2)
  assert.ok(recap.places.length >= 1)
})

test('best find is the cheapest bottle they rated well', () => {
  assert.equal(recap.bestFind.wine.name, 'Catena Malbec')
  assert.equal(recap.bestFind.price, 22)
})

test('busiest month', () => {
  assert.equal(recap.busiestMonth.label, 'June')
  assert.equal(recap.busiestMonth.count, 4)
})

test('a taste line comes from the wines they liked', () => {
  assert.equal(typeof recap.tasteLine, 'string')
  assert.ok(recap.tasteLine.length > 3)
})

test('a quiet year has nothing to recap', () => {
  const quiet = recapLib.buildYearInWine(cellar, 2024, 'taste_first')
  assert.equal(quiet.tastings, 0)
  assert.equal(recapLib.hasYearToRecap(quiet), false)
  assert.equal(recapLib.hasYearToRecap(recap), true)
})

test('which year to recap, and when the banner shows', () => {
  assert.equal(recapLib.recapYearFor(new Date(2027, 0, 10)), 2026)
  assert.equal(recapLib.recapYearFor(new Date(2027, 0, 20)), 2027)
  assert.equal(recapLib.recapYearFor(new Date(2026, 11, 9)), 2026)
  assert.equal(recapLib.isRecapSeason(new Date(2026, 11, 9)), true)
  assert.equal(recapLib.isRecapSeason(new Date(2027, 0, 15)), true)
  assert.equal(recapLib.isRecapSeason(new Date(2027, 0, 16)), false)
  assert.equal(recapLib.isRecapSeason(new Date(2026, 6, 1)), false)
  assert.equal(recapLib.isYearSoFar(2026, new Date(2026, 6, 1)), true)
  assert.equal(recapLib.isYearSoFar(2026, new Date(2026, 11, 9)), false)
})

test('the card shows four numbers and the caption names the favorite', () => {
  const stats = card.yearCardStats(recap)
  assert.equal(stats.length, 4)
  assert.deepEqual(stats[0], { value: '6', label: 'tastings' })
  assert.match(recapLib.yearRecapCaption(recap), /My 2026 in wine on Decanti: 6 tastings, 3 countries, favorite: Catena Malbec\./)
})
