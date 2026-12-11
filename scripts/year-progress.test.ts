import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const lib = await server.ssrLoadModule('/src/lib/yearProgress.ts')
const levels = await server.ssrLoadModule('/src/lib/playerLevel.ts')

test.after(async () => {
  await server.close()
})

let id = 0
const wine = (triedOn: string, extra: Record<string, unknown> = {}) => {
  const [y, m, d] = triedOn.split('-').map(Number)
  return {
    id: String(++id), name: `Wine ${id}`, winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
    ratingEnjoyment: 7, ratingValue: null, rating: 7, notes: '', purchasedAt: '', price: null, taste: {},
    triedOn, addedAt: new Date(y!, m! - 1, d!, 12).getTime(), ...extra,
  }
}

const noTiers = { social: 'gold' }
const lastYear = Array.from({ length: 3 }, (_, i) => wine(`2025-0${i + 1}-10`))
const thisYear = [
  ...['tuscany', 'chianti', 'brunello'].map((r, i) => wine(`2026-0${i + 2}-10`, { region: `${r}, Italy` })),
  ...Array.from({ length: 6 }, (_, i) => wine(`2026-0${i + 3}-20`)),
  wine('2026-12-02', { type: 'Sparkling' }),
  wine('2026-12-05', { type: 'Sparkling' }),
]
const cellar = [...lastYear, ...thisYear]

test('levels, badge tiers and journeys come from the dates on the wines', () => {
  const p = lib.buildYearProgress({
    wines: cellar, year: 2026, earnedTiers: noTiers, completedJourneys: new Set(), now: new Date(2027, 0, 5),
  })
  assert.ok(p.endLevel > p.startLevel)
  // 3 wines before the year (bronze), 14 by its end (silver).
  assert.deepEqual(p.badges.find((b: { id: string }) => b.id === 'first_pour'), {
    id: 'first_pour', title: 'First Pour', tier: 'silver', steps: 1,
  })
  assert.deepEqual(p.journeys, ['Tuscan Trail'])
  assert.ok(p.badges.some((b: { id: string; tier: string }) => b.id === 'pathfinder' && b.tier === 'bronze'))
  // Friends can't be dated, so Social never shows as earned in the year.
  assert.ok(!p.badges.some((b: { id: string }) => b.id === 'social'))
  assert.equal(p.endTitle, levels.levelTitle(p.endLevel))
})

test('only months on the current challenge list count', () => {
  const p = lib.buildYearProgress({
    wines: cellar, year: 2026, earnedTiers: noTiers, completedJourneys: new Set(), now: new Date(2027, 0, 5),
  })
  // Tuscan wines in Feb–Apr would pass April's journey challenge, but April
  // 2026 had a different challenge.
  assert.deepEqual(p.challenges, ['Bubbles'])
})

test('a year still going uses the level on the profile and stops at this month', () => {
  const p = lib.buildYearProgress({
    wines: cellar, year: 2026, earnedTiers: noTiers, completedJourneys: new Set(),
    currentLevel: 9, now: new Date(2026, 11, 11),
  })
  assert.equal(p.endLevel, 9)
  assert.equal(p.endTitle, 'Enthusiast')
})

test('the start level never shows above the end level', () => {
  const p = lib.buildYearProgress({
    wines: cellar, year: 2026, earnedTiers: noTiers, completedJourneys: new Set(),
    currentLevel: 1, now: new Date(2026, 11, 11),
  })
  assert.equal(p.startLevel, 1)
  assert.equal(p.endLevel, 1)
})

test('a quiet year has nothing to show', () => {
  const p = lib.buildYearProgress({
    wines: lastYear, year: 2026, earnedTiers: noTiers, completedJourneys: new Set(), now: new Date(2027, 0, 5),
  })
  assert.equal(lib.hasYearProgress(p), false)
  assert.equal(lib.hasYearProgress(null), false)
})
