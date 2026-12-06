import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const { rankPlacement, rankHeadline } = await server.ssrLoadModule('/src/lib/rankReveal.ts')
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
  assert.equal(rankHeadline(placement), '#2 of 4 in your cellar')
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
