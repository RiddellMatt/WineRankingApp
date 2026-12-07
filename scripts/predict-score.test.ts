import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { predictScore } = await server.ssrLoadModule('/src/lib/predictScore.ts')

test.after(async () => {
  await server.close()
})

let id = 0
const wine = (name: string, score: number, extra: Record<string, unknown> = {}) => ({
  id: String(++id), name, winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
  ratingEnjoyment: score, ratingValue: null, rating: score, addedAt: id, ...extra,
})

const cellar = [
  wine('Meiomi Pinot Noir', 9, { varietal: 'Pinot Noir' }),
  wine('Willamette Pinot Noir', 9, { varietal: 'Pinot Noir', region: 'Willamette Valley' }),
  wine('Napa Cabernet', 5, { varietal: 'Cabernet Sauvignon', region: 'Napa Valley' }),
  wine('Sancerre', 6, { varietal: 'Sauvignon Blanc', type: 'White', region: 'Loire' }),
]

test('no prediction until three wines are rated', () => {
  assert.equal(predictScore({ name: 'Anything' }, cellar.slice(0, 2), 'taste_first'), null)
})

test('a loved grape pulls the guess above the average', () => {
  const p = predictScore({ name: 'Sea Smoke Pinot Noir', type: 'Red' }, cellar, 'taste_first')
  assert.ok(p.score >= 8, `expected at least 8, got ${p.score}`)
  assert.equal(p.basis, 'your 2 Pinot Noirs')
  assert.equal(p.alreadyRated, false)
})

test('a grape they rated low pulls the guess down', () => {
  const p = predictScore({ name: 'Caymus Cabernet Sauvignon', type: 'Red' }, cellar, 'taste_first')
  assert.ok(p.score < 7, `expected below 7, got ${p.score}`)
})

test('menu text is searched for the grape and region', () => {
  const p = predictScore({ name: 'Domaine X', extraText: 'Pinot Noir, Willamette Valley 2021' }, cellar, 'taste_first')
  assert.ok(p.score >= 8)
})

test('a wine already in the cellar returns its own score', () => {
  const p = predictScore({ name: 'meiomi pinot noir' }, cellar, 'taste_first')
  assert.equal(p.alreadyRated, true)
  assert.equal(p.score, 9)
})

test('an unknown wine stays near the overall average', () => {
  const p = predictScore({ name: 'Mystery Bottle' }, cellar, 'taste_first')
  assert.equal(p.confidence, 'low')
  assert.ok(Math.abs(p.score - 7.25) <= 0.25)
})

test('the explanation names the most specific match', () => {
  const p = predictScore({ name: 'Caymus Cabernet Sauvignon', type: 'Red' }, cellar, 'taste_first')
  assert.equal(p.basis, 'the Cabernet Sauvignon you rated')
})
