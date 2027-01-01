import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { id, schemaFiles } from './support/friends-database.ts'
import { missingPrograms, startApi, token } from './support/postgrest.ts'

/**
 * Issue #1015: the write of an Undo of "Had it again" lands only while the dates
 * are still the ones it read, as the app's own functions send it through
 * PostgREST, under the database's own rules.
 */

const PERSON = id(1)
const WINE = id(1001)
const OLD = { triedOn: '2026-05-01' }
const MINE = { triedOn: '2026-12-31', id: '3f0b1c9e-6a1e-4a55-9a53-1f1f6a2d9b10' }
/** Another device's, with characters a filter could trip over. */
const THEIRS = { triedOn: '2026-12-31', id: 'a,b.(c)"d &e=f' }

test('an Undo writes only while the dates are still the ones it read', { skip: missingPrograms("the Undo write wasn't") }, async (t) => {
  const api = await startApi([
    ...schemaFiles().map(({ sql }) => sql),
    `insert into auth.users (id, email) values ('${PERSON}', 'person@example.com');
     insert into public.wines (id, user_id, name, type, rating, added_at, pours)
       values ('${WINE}', '${PERSON}', 'Wine', 'Red', 8, 1, '${JSON.stringify([OLD, MINE])}');`,
  ])
  t.after(() => api.stop())
  const app = createClient(api.url, token({ role: 'authenticated', sub: PERSON }), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  })
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    logLevel: 'error',
    plugins: [{
      name: 'stand-in-client',
      enforce: 'pre',
      resolveId: (source, importer) => (source === './supabase' && importer?.endsWith('/lib/wineDb.ts') ? '\0client' : undefined),
      load: (module) => (module === '\0client' ? 'export const getSupabase = () => globalThis.__pourClient' : undefined),
    }],
  })
  t.after(() => server.close())
  Object.assign(globalThis, { __pourClient: app })
  const { readWinePours, replaceWinePours } = await server.ssrLoadModule('/src/lib/wineDb.ts')
  const stored = () => JSON.parse(api.sql(`select pours from public.wines where id = '${WINE}'`))

  const read = await readWinePours(PERSON, WINE)
  assert.deepEqual(read, [OLD, MINE])
  // Another device's date lands between the read and the write.
  api.sql(`update public.wines set pours = '${JSON.stringify([OLD, MINE, THEIRS])}' where id = '${WINE}'`)
  assert.equal(await replaceWinePours(PERSON, WINE, read, [OLD]), false)
  assert.deepEqual(stored(), [OLD, MINE, THEIRS])
  // Read again, it goes through, and only the dates are written.
  assert.equal(await replaceWinePours(PERSON, WINE, await readWinePours(PERSON, WINE), [OLD, THEIRS]), true)
  assert.deepEqual(stored(), [OLD, THEIRS])
  assert.equal(await replaceWinePours(PERSON, WINE, [OLD, THEIRS], []), true)
  assert.equal(await replaceWinePours(PERSON, WINE, [], [OLD]), true)
  assert.equal(await readWinePours(PERSON, id(2)), null)
})
