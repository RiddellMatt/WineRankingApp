import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

type Def = { id: string; title: string; icon: string }

const sql = readFileSync('supabase/migrations/20261213_security_audit_fixes.sql', 'utf8')

/** The (id, title, icon) rows of one catalog function in the migration. */
function catalog(fn: string): Def[] {
  const start = sql.indexOf(`function private.${fn}(`)
  assert.ok(start >= 0, `${fn} is missing from the migration`)
  const body = sql.slice(start, sql.indexOf('$$;', start))
  return [...body.matchAll(/\('([^']+)', '([^']+)', '([^']+)'\)/g)].map(([, id, title, icon]) => ({
    id,
    title,
    icon,
  }))
}

function pick(defs: Def[]): Def[] {
  return defs.map(({ id, title, icon }) => ({ id, title, icon }))
}

test('the server badge catalog matches BADGE_DEFINITIONS', () => {
  assert.deepEqual(catalog('badge_catalog_entry'), pick(badges.BADGE_DEFINITIONS as Def[]))
})

test('the server journey catalog matches JOURNEY_DEFINITIONS', () => {
  assert.deepEqual(catalog('journey_catalog_entry'), pick(journeys.JOURNEY_DEFINITIONS as Def[]))
})
