import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const badges = await server.ssrLoadModule('/src/lib/badges.ts')
const journeys = await server.ssrLoadModule('/src/lib/journeys.ts')

test.after(async () => {
  await server.close()
})

type Def = { id: string; thresholds: number[] }
const defs = badges.BADGE_DEFINITIONS as Def[]
/** Goals before this change, for the tiers old builds know: bronze, silver, gold, diamond. */
const OLD_SERVER_GOALS = { bronze: 10, silver: 25, gold: 50, diamond: 100 }
const TIER_INDEX = { bronze: 0, silver: 1, gold: 2, platinum: 3, diamond: 4 }

function tierOf(id: string, input: Record<string, unknown>): string {
  const row = (badges.computeBadgeProgress({ wines: [], friendCount: 0, ...input }) as {
    id: string
    tier: string
  }[]).find((b) => b.id === id)
  return row!.tier
}

function triedWine(i: number) {
  return { id: `w${i}`, name: `Wine ${i}`, winery: '', vintage: null, type: 'red', varietal: '', region: '', purchasedAt: '', price: null, ratingEnjoyment: 7, status: 'tried' }
}

test('goals rise from bronze to diamond for every badge', () => {
  for (const def of defs) {
    assert.equal(def.thresholds.length, 5, def.id)
    for (let i = 1; i < 5; i++) assert.ok(def.thresholds[i] > def.thresholds[i - 1], def.id)
  }
})

test('bronze is reachable in a first session', () => {
  for (const def of defs) assert.ok(def.thresholds[0] <= 3, `${def.id} bronze at ${def.thresholds[0]}`)
  assert.equal(tierOf('first_pour', { wines: [triedWine(1)] }), 'bronze')
})

test('Pathfinder diamond is within reach of the journeys there are', () => {
  const pathfinder = defs.find((d) => d.id === 'pathfinder')!
  const total = journeys.JOURNEY_DEFINITIONS.length
  assert.ok(pathfinder.thresholds[4] <= total)
  const all = new Set((journeys.JOURNEY_DEFINITIONS as { id: string }[]).map((j) => j.id))
  assert.equal(tierOf('pathfinder', { completedJourneys: all }), 'diamond')
})

test('no goal is above the old one for the same tier, so builds already out are never refused', () => {
  for (const def of defs) {
    if (def.id === 'host') continue
    for (const [tier, old] of Object.entries(OLD_SERVER_GOALS)) {
      const goal = def.thresholds[TIER_INDEX[tier as keyof typeof TIER_INDEX]]
      assert.ok(goal <= old, `${def.id} ${tier}: ${goal} > ${old}`)
    }
  }
})

test('platinum sits between gold and diamond', () => {
  const firstPour = (n: number) =>
    tierOf('first_pour', { wines: Array.from({ length: n }, (_, i) => triedWine(i)) })
  assert.equal(firstPour(25), 'gold')
  assert.equal(firstPour(49), 'gold')
  assert.equal(firstPour(50), 'platinum')
  assert.equal(firstPour(99), 'platinum')
  assert.equal(firstPour(100), 'diamond')
  const row = (badges.computeBadgeProgress({
    wines: Array.from({ length: 30 }, (_, i) => triedWine(i)),
    friendCount: 0,
  }) as { id: string; nextThreshold: number | null }[]).find((b) => b.id === 'first_pour')!
  assert.equal(row.nextThreshold, 50)
  assert.equal(badges.nextThresholdAfterTier('gold', [1, 10, 25, 50, 100]), 50)
  assert.equal(badges.nextThresholdAfterTier('platinum', [1, 10, 25, 50, 100]), 100)
  assert.equal(badges.nextThresholdAfterTier('diamond', [1, 10, 25, 50, 100]), null)
})

test('tier ranks match the server: locked 0 to diamond 5, platinum stored as gold for old builds', () => {
  assert.deepEqual(
    ['locked', 'bronze', 'silver', 'gold', 'platinum', 'diamond'].map(badges.tierRank),
    [0, 1, 2, 3, 4, 5],
  )
  assert.equal(badges.tierFromRank(4), 'platinum')
  assert.equal(badges.tierFromRank(9), 'diamond')
  assert.equal(badges.tierFromRank(-1), 'locked')
  assert.equal(badges.legacyTierLabel('platinum'), 'gold')
  assert.equal(badges.legacyTierLabel('diamond'), 'diamond')
  assert.ok(badges.compareTiers('platinum', 'gold') > 0)
  assert.ok(badges.compareTiers('diamond', 'platinum') > 0)
})

function serverGoals(sql: string): Map<string, number[]> {
  const body = sql.slice(sql.lastIndexOf('create or replace function private.badge_tier_requirement'))
  const fn = body.slice(0, body.indexOf('$$;'))
  const goals = new Map<string, number[]>()
  for (const m of fn.matchAll(/badge_id = '(\w+)' then \(array\[([\d, ]+)\]\)/g)) {
    goals.set(m[1], m[2].split(',').map((n) => Number(n.trim())))
  }
  return goals
}

test('server tier check matches the app in every SQL copy', () => {
  const latestMigration = readdirSync('supabase/migrations')
    .filter((f) => readFileSync(`supabase/migrations/${f}`, 'utf8').includes('function private.badge_tier_requirement'))
    .sort()
    .at(-1)!
  for (const path of ['supabase/schema.sql', 'scripts/reset-profile.sql', `supabase/migrations/${latestMigration}`]) {
    const goals = serverGoals(readFileSync(path, 'utf8'))
    for (const def of defs) assert.deepEqual(goals.get(def.id), def.thresholds, `${path}: ${def.id}`)
  }
})
