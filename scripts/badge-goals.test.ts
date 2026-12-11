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
const OLD_SERVER_GOALS = [10, 25, 50, 100]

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
    assert.equal(def.thresholds.length, 4, def.id)
    for (let i = 1; i < 4; i++) assert.ok(def.thresholds[i] > def.thresholds[i - 1], def.id)
  }
})

test('bronze is reachable in a first session', () => {
  for (const def of defs) assert.ok(def.thresholds[0] <= 3, `${def.id} bronze at ${def.thresholds[0]}`)
  assert.equal(tierOf('first_pour', { wines: [triedWine(1)] }), 'bronze')
})

test('Pathfinder diamond is every journey there is, and no more', () => {
  const pathfinder = defs.find((d) => d.id === 'pathfinder')!
  const total = journeys.JOURNEY_DEFINITIONS.length
  assert.equal(pathfinder.thresholds[3], total)
  const all = new Set((journeys.JOURNEY_DEFINITIONS as { id: string }[]).map((j) => j.id))
  assert.equal(tierOf('pathfinder', { completedJourneys: all }), 'diamond')
})

test('no goal is above the old server goal, so old and new servers both accept new tiers', () => {
  for (const def of defs) {
    if (def.id === 'host') continue
    def.thresholds.forEach((goal, i) => assert.ok(goal <= OLD_SERVER_GOALS[i], `${def.id} tier ${i}`))
  }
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
