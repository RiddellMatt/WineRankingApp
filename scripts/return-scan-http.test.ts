import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_FREE_SCAN_DAILY_CAP, reserveScan, type ScanQuotaResult } from '../supabase/functions/_shared/scanPreflight.ts'
import { DAILY_SCAN_ATTEMPTS, FREE_AI_SCANS, GUEST_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'
import { GUEST, OWNER, PEOPLE_SQL, schemaFiles, STRANGER } from './support/friends-database.ts'
import { missingPrograms, startApi, token, type Api } from './support/postgrest.ts'

/**
 * Issue #957: the scan functions' own code and the app's call, through supabase-js,
 * a real PostgREST and a real Postgres. Calls at the same moment run in connections
 * of their own here. Row by row: return-scan-database.test.ts.
 */

const skip = missingPrograms("giving a scan back wasn't")
const PREVIOUS = '20270110_activity_guard_lock.sql'

const client = (api: Api, claims: Record<string, unknown>) =>
  createClient(api.url, token(claims), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  })
const person = (api: Api, sub: string) => client(api, { role: 'authenticated', sub })
const quota = (limit: number): ScanQuotaResult => ({ count: 0, limit, isPro: false, tables: ['label_scan_usage', 'menu_scan_usage'], since: null })
const hold = (server: SupabaseClient, who: string, scanId: string | null, limit = 1000, table: 'menu_scan_usage' | 'label_scan_usage' = 'menu_scan_usage') =>
  reserveScan(server as never, who, table, quota(limit), 'pro_required', 'quota_exceeded', scanId)
const counted = (api: Api, who: string) =>
  Number(api.sql(`select (select count(*) from public.menu_scan_usage where user_id = '${who}' and counted) + (select count(*) from public.label_scan_usage where user_id = '${who}' and counted)`))
const answers = (results: { data: unknown }[]) => results.map(({ data }) => String(data)).sort()

test('with the migration', { skip }, async (t) => {
  const api = await startApi([...schemaFiles().map(({ sql }) => sql), PEOPLE_SQL])
  t.after(() => api.stop())
  const server = client(api, { role: 'service_role' })
  t.beforeEach(() => void api.sql('delete from public.menu_scan_usage; delete from public.label_scan_usage;'))

  await t.test('a scan held by the functions is given back by the app, once', async () => {
    for (const table of ['menu_scan_usage', 'label_scan_usage'] as const) {
      const scanId = crypto.randomUUID()
      await hold(server, OWNER, scanId, 1000, table)
      assert.equal(counted(api, OWNER), 1)
      const app = person(api, OWNER)
      for (const answer of ['returned', 'already']) {
        assert.deepEqual((await app.rpc('return_scan', { scan_id: scanId })).data, answer)
        assert.equal(counted(api, OWNER), 0)
      }
    }
  })

  await t.test("criterion 6: another account's scan is none, and signed out is refused", async () => {
    const scanId = crypto.randomUUID()
    await hold(server, OWNER, scanId)
    assert.equal((await person(api, STRANGER).rpc('return_scan', { scan_id: scanId })).data, 'none')
    const out = await client(api, { role: 'anon' }).rpc('return_scan', { scan_id: scanId })
    assert.deepEqual([out.status, out.error?.code], [401, '42501'])
    assert.equal(counted(api, OWNER), 1)
  })

  await t.test('criterion 7: calls at the same moment never pass the cap', async () => {
    for (const [who, allowance] of [[GUEST, GUEST_AI_SCANS], [OWNER, FREE_AI_SCANS]] as const) {
      for (let round = 0; round < 5; round++) {
        api.sql('delete from public.menu_scan_usage; delete from public.label_scan_usage;')
        const ids = Array.from({ length: 12 }, () => crypto.randomUUID())
        for (const [n, scanId] of ids.entries()) await hold(server, who, scanId, 1000, n % 2 ? 'menu_scan_usage' : 'label_scan_usage')
        const app = person(api, who)
        const got = answers(await Promise.all(ids.map((scanId) => app.rpc('return_scan', { scan_id: scanId }))))
        assert.deepEqual(got, [...Array(12 - allowance).fill('cap'), ...Array(allowance).fill('returned')])
        assert.equal(counted(api, who), 12 - allowance)
      }
    }
  })

  await t.test('criterion 6: one scan asked for many times at once is given back once', async () => {
    const scanId = crypto.randomUUID()
    await hold(server, OWNER, scanId)
    const app = person(api, OWNER)
    const got = answers(await Promise.all(Array.from({ length: 10 }, () => app.rpc('return_scan', { scan_id: scanId }))))
    assert.deepEqual(got, [...Array(9).fill('already'), 'returned'])
  })

  await t.test('the server releasing a scan that was given back changes nothing', async () => {
    const scanId = crypto.randomUUID()
    const held = await hold(server, OWNER, scanId)
    await person(api, OWNER).rpc('return_scan', { scan_id: scanId })
    await held.release()
    assert.equal(api.sql('select counted, returned_at is not null from public.menu_scan_usage'), 'f|t')
  })

  await t.test('a scan given back opens the last free scan again', async () => {
    const scanId = crypto.randomUUID()
    await hold(server, GUEST, scanId, 1)
    await assert.rejects(hold(server, GUEST, crypto.randomUUID(), 1), { code: 'pro_required' })
    await person(api, GUEST).rpc('return_scan', { scan_id: scanId })
    await hold(server, GUEST, crypto.randomUUID(), 1)
  })

  await t.test('criterion 8: scans given back still count toward both daily limits', async () => {
    const givenBack = (who: string, rows: number) =>
      api.sql(`insert into public.menu_scan_usage (user_id, free, counted, client_ref, returned_at) select '${who}', true, false, gen_random_uuid(), now() from generate_series(1, ${rows})`)
    givenBack(OWNER, DAILY_SCAN_ATTEMPTS - 1)
    await hold(server, OWNER, null)
    await assert.rejects(hold(server, OWNER, null), { code: 'rate_limited' })
    givenBack(STRANGER, DEFAULT_FREE_SCAN_DAILY_CAP - DAILY_SCAN_ATTEMPTS)
    await assert.rejects(hold(server, GUEST, null), { code: 'free_scans_busy' })
  })

  await t.test("today's app, which sends no id, scans as before", async () => {
    await hold(server, OWNER, null)
    assert.equal(api.sql('select counted, free, client_ref is null from public.menu_scan_usage'), 't|t|t')
  })
})

test('before the migration, the new functions still hold a scan, and the new app is told no', { skip }, async (t) => {
  const api = await startApi([...schemaFiles(PREVIOUS).map(({ sql }) => sql), PEOPLE_SQL])
  t.after(() => api.stop())
  const server = client(api, { role: 'service_role' })
  const scanId = crypto.randomUUID()
  for (const table of ['menu_scan_usage', 'label_scan_usage'] as const) {
    const held = await hold(server, OWNER, scanId, 1000, table)
    assert.equal(api.sql(`select counted, free from public.${table}`), 't|t', 'one row, counted and free')
    await held.release()
    assert.equal(counted(api, OWNER), 0)
  }
  const { data, error } = await person(api, OWNER).rpc('return_scan', { scan_id: scanId })
  assert.deepEqual([data, error?.code], [null, 'PGRST202'])
})
