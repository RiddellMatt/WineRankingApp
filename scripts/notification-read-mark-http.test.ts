import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { FRIEND, id, OWNER, PEOPLE_SQL, schemaFiles } from './support/friends-database.ts'
import { missingPrograms, startApi, token } from './support/postgrest.ts'

/**
 * Issue #817: the app's own "mark as read" code, supabase-js, a real PostgREST
 * and a real Postgres with every migration. Field by field, and the undo:
 * notification-read-mark-database.test.ts.
 */

const skip = missingPrograms("a notice's read mark wasn't")
const FIRST = id(101)
const SECOND = id(102)

/** Every change the app sent. */
const sent: unknown[] = []
let send: (path: string, init?: RequestInit) => Promise<Response>
const client = (claims: Record<string, unknown>) =>
  createClient('https://example.test', token(claims), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        if (init?.method === 'PATCH') sent.push(JSON.parse(String(init.body)))
        return send(String(input).replace('https://example.test/rest/v1', ''), init)
      },
    },
  })
const app = client({ role: 'authenticated', sub: OWNER })
;(globalThis as Record<string, unknown>).__supabase = app

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'fake-supabase',
      enforce: 'pre',
      load: (file) =>
        file.endsWith('/src/lib/supabase.ts')
          ? 'export const isSupabaseConfigured = true\nexport const getSupabase = () => globalThis.__supabase'
          : undefined,
    },
  ],
})
test.after(() => vite.close())
const { markNotificationRead, markAllNotificationsRead } = (await vite.ssrLoadModule('/src/lib/notificationsDb.ts')) as typeof import('../src/lib/notificationsDb.ts')
test.beforeEach(() => void (sent.length = 0))

test('marking one or all as read sends the read mark and nothing else', async () => {
  send = async () => new Response(null, { status: 204 })
  await markNotificationRead(FIRST)
  await markAllNotificationsRead()
  assert.deepEqual(sent.map((body) => Object.keys(body as object)), [['read_at'], ['read_at']])
})

test('notices over HTTP', { skip }, async (t) => {
  const api = await startApi([...schemaFiles().map(({ sql }) => sql), PEOPLE_SQL])
  t.after(() => api.stop())
  send = (path, init) => fetch(api.url + path, init)
  const read = () => api.sql('select id from public.notifications where read_at is not null order by id').split('\n').filter(Boolean)
  const all = () => api.sql('select n from public.notifications n order by id')
  t.beforeEach(() => {
    api.sql(`
      delete from public.notifications;
      insert into public.notifications (id, recipient_id, actor_id, type) values
        ('${FIRST}', '${OWNER}', '${FRIEND}', 'reaction'), ('${SECOND}', '${OWNER}', '${FRIEND}', 'friend_accepted'), ('${id(103)}', '${FRIEND}', '${OWNER}', 'reaction');
    `)
  })

  await t.test('criterion 1: the app marks one as read', async () => {
    await markNotificationRead(FIRST)
    assert.deepEqual(read(), [FIRST])
  })

  await t.test("criterion 1: the app marks all as read, and only that person's", async () => {
    await markAllNotificationsRead()
    assert.deepEqual(read(), [FIRST, SECOND])
  })

  await t.test('criterion 2: a change to any other field is refused', async () => {
    const before = all()
    const values = { id: id(109), recipient_id: OWNER, actor_id: null, type: 'friend_request', payload: {}, created_at: '2026-01-01T00:00:00Z' }
    for (const [field, value] of Object.entries(values)) {
      for (const change of [{ [field]: value }, { [field]: value, read_at: '2027-01-01T00:00:00Z' }]) {
        const { error, status } = await app.from('notifications').update(change).eq('id', FIRST)
        assert.deepEqual([status, error?.code], [403, '42501'], Object.keys(change).join(' and '))
      }
    }
    assert.equal(all(), before)
  })

  await t.test('criterion 3: the server role still changes any field', async () => {
    const { error } = await client({ role: 'service_role' }).from('notifications').update({ type: 'friend_accepted', payload: { a: 1 } }).eq('id', FIRST)
    assert.equal(error, null)
    assert.equal(api.sql(`select type, payload from public.notifications where id = '${FIRST}'`), 'friend_accepted|{"a": 1}')
  })
})
