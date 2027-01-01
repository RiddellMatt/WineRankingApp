import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const { isFirstScore, rankPlacement, rankHeadline } = await server.ssrLoadModule('/src/lib/rankReveal.ts')
const { compareByRank } = await server.ssrLoadModule('/src/lib/ranking.ts')

test.after(async () => {
  await server.close()
})

function wine(id: string, enjoyment: number, addedAt = 1) {
  return {
    id,
    name: id,
    winery: '',
    vintage: null,
    type: 'Red',
    varietal: '',
    region: '',
    price: null,
    ratingEnjoyment: enjoyment,
    ratingValue: null,
    rating: enjoyment,
    notes: '',
    purchasedAt: '',
    status: 'tried',
    addedAt,
  }
}

const cellar = [wine('Barolo', 9), wine('Rioja', 7), wine('Chianti', 5)]

test('a new wine lands between its neighbours', () => {
  const placement = rankPlacement(cellar, wine('Malbec', 8, 2), 'taste_first')
  assert.equal(placement.rank, 2)
  assert.equal(placement.total, 4)
  assert.equal(placement.above.id, 'Barolo')
  assert.equal(placement.below.id, 'Rioja')
  // A move onto the podium is news.
  assert.equal(rankHeadline(placement), 'New #2 of 4 in your cellar')
})

test('a wine that beats the top is the new number one', () => {
  const placement = rankPlacement(cellar, wine('Opus', 10, 2), 'taste_first')
  assert.equal(placement.rank, 1)
  assert.equal(placement.newTop, true)
  assert.equal(rankHeadline(placement), 'Your new #1')
})

test('an unrated wine has no place', () => {
  const placement = rankPlacement(cellar, wine('Later', 0, 2), 'taste_first')
  assert.equal(placement.rank, null)
  assert.equal(rankHeadline(placement), 'Saved to your cellar')
})

test('a tie goes to the more recent bottle', () => {
  const older = wine('Aaa', 8, 1)
  const newer = wine('Zzz', 8, 5)
  assert.ok(compareByRank(newer, older, 'taste_first') < 0)
})

test('a new wine in second or third place says so, once there are more than three', () => {
  const cellar = [wine('a', 9), wine('b', 8), wine('c', 7), wine('d', 6)]
  const second = rankPlacement(cellar, wine('new', 8.5), 'enjoyment')
  assert.equal(second.rank, 2)
  assert.equal(rankHeadline(second), 'New #2 of 5 in your cellar')
  // Staying put isn't news.
  const same = rankPlacement(cellar, wine('b', 8), 'enjoyment')
  assert.equal(same.newPodium, false)
  // With three or fewer wines, every place is on the podium.
  const small = rankPlacement([wine('a', 9)], wine('new', 8), 'enjoyment')
  assert.equal(rankHeadline(small), '#2 of 2')
})

test('only the first score of a tried wine counts as a first score (#1118)', () => {
  const first = (before: unknown, saved: unknown) => isFirstScore(before, saved, 'taste_first')
  const unrated = wine('Later', 0)
  assert.equal(first([...cellar, unrated], wine('Later', 8)), true)
  assert.equal(first([unrated], wine('Later', 8)), true)
  // Saved again without a score, or a score changed.
  assert.equal(first([unrated], unrated), false)
  assert.equal(first(cellar, wine('Chianti', 10)), false)
  // Not in the cellar yet, or still to try: those are new wines.
  assert.equal(first(cellar, wine('Malbec', 8)), false)
  assert.equal(first([{ ...unrated, status: 'wishlist' }], wine('Later', 8)), false)
  assert.equal(first([unrated], { ...wine('Later', 8), status: 'wishlist' }), false)
})
