import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_FREE_SCAN_DAILY_CAP,
  freeScanCapAllows,
  reserveScan,
  scanIdFrom,
  ScanPreflightError,
  type ScanQuotaResult,
} from '../supabase/functions/_shared/scanPreflight'
import { DAILY_SCAN_ATTEMPTS, reservationAllowed } from '../supabase/functions/_shared/scanQuota'

type Row = { id: string; user_id: string; created_at: string; counted: boolean; client_ref?: string }

/** Just enough of the Supabase client for the usage tables, in memory. `failCount`: that count, from 1, fails. */
function fakeAdmin(seed: Partial<Record<string, Row[]>> = {}, { failCount = 0 } = {}) {
  let counts = 0
  const tables: Record<string, Row[]> = {
    menu_scan_usage: [...(seed.menu_scan_usage ?? [])],
    label_scan_usage: [...(seed.label_scan_usage ?? [])],
  }
  let clock = Date.parse('2026-12-11T12:00:00Z')
  let nextId = 0
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  const from = (name: string) => {
    const rows = tables[name]
    return {
      select: () => {
        const filters: ((r: Row) => boolean)[] = []
        const q = {
          eq: (col: keyof Row, v: unknown) => (filters.push((r) => r[col] === v), q),
          gte: (col: keyof Row, v: string) => (filters.push((r) => String(r[col]) >= v), q),
          lt: (col: keyof Row, v: string) => (filters.push((r) => String(r[col]) < v), q),
          then: (done: (res: { count: number | null; error: Error | null }) => void) =>
            ++counts === failCount ? tick().then(() => done({ count: null, error: new Error('timeout') })) : tick().then(() => done({ count: rows.filter((r) => filters.every((f) => f(r))).length, error: null })),
        }
        return q
      },
      insert: (row: { user_id: string; counted: boolean }) => ({
        select: () => ({
          single: async () => {
            await tick()
            clock += 1
            const full = { ...row, id: `r${nextId++}`, created_at: new Date(clock).toISOString() }
            rows.push(full)
            return { data: full, error: null }
          },
        }),
      }),
      update: (patch: Partial<Row>) => ({
        eq: async (_col: 'id', id: string) => {
          await tick()
          const row = rows.find((r) => r.id === id)
          if (row) Object.assign(row, patch)
          return { error: null }
        },
      }),
    }
  }
  return { admin: { from } as never, tables }
}

const freeQuota = (limit: number): ScanQuotaResult => ({
  count: 0,
  limit,
  isPro: false,
  tables: ['label_scan_usage', 'menu_scan_usage'],
  since: null,
})

const reserve = (admin: never, quota: ScanQuotaResult) =>
  reserveScan(admin, 'u1', 'menu_scan_usage', quota, 'pro_required', 'quota_exceeded')

test('a reserved scan goes ahead only while scans before it are under the limit', () => {
  assert.equal(reservationAllowed(0, 2), true)
  assert.equal(reservationAllowed(1, 2), true)
  assert.equal(reservationAllowed(2, 2), false)
})

test('a burst of parallel scans gets only the free allowance through', async () => {
  const { admin, tables } = fakeAdmin()
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => reserve(admin, freeQuota(2))),
  )
  const passed = results.filter((r) => r.status === 'fulfilled')
  const refused = results.filter((r) => r.status === 'rejected')
  assert.equal(passed.length, 2)
  for (const r of refused) {
    const reason = (r as PromiseRejectedResult).reason
    assert.ok(reason instanceof ScanPreflightError)
    assert.equal(reason.code, 'pro_required')
  }
  // Refused scans keep a row, but it doesn't use up a scan.
  assert.equal(tables.menu_scan_usage.filter((r) => r.counted).length, 2)
  assert.equal(tables.menu_scan_usage.length, 8)
})

test('a Pro account over its monthly limit gets quota_exceeded', async () => {
  const { admin } = fakeAdmin()
  const pro = { ...freeQuota(1), isPro: true, tables: ['menu_scan_usage' as const] }
  await reserve(admin, pro)
  await assert.rejects(reserve(admin, pro), (e: ScanPreflightError) => e.code === 'quota_exceeded')
})

test('releasing a failed scan gives the scan back', async () => {
  const { admin, tables } = fakeAdmin()
  const first = await reserve(admin, freeQuota(1))
  await first.release()
  await first.release()
  assert.equal(tables.menu_scan_usage[0].counted, false)
  await reserve(admin, freeQuota(1))
})

test('failed and empty scans still count toward the daily attempt cap', async () => {
  const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const uncounted = Array.from({ length: DAILY_SCAN_ATTEMPTS }, (_, i) => ({
    id: `old${i}`,
    user_id: 'u1',
    created_at: recent,
    counted: false,
  }))
  const { admin, tables } = fakeAdmin({ label_scan_usage: uncounted })
  await assert.rejects(reserve(admin, freeQuota(5)), (e: ScanPreflightError) => e.code === 'rate_limited')
  assert.equal(tables.menu_scan_usage.length, 0)
})

test('the free-scan cap lets scans through until the day is used up', () => {
  assert.equal(freeScanCapAllows(0, DEFAULT_FREE_SCAN_DAILY_CAP), true)
  assert.equal(freeScanCapAllows(DEFAULT_FREE_SCAN_DAILY_CAP - 1, DEFAULT_FREE_SCAN_DAILY_CAP), true)
  assert.equal(freeScanCapAllows(DEFAULT_FREE_SCAN_DAILY_CAP, DEFAULT_FREE_SCAN_DAILY_CAP), false)
})

// #957
test('criterion 9: a recheck that fails after the scan is held releases it', async () => {
  // The first four counts come before the row is stored; the recheck counts both tables.
  for (const failCount of [5, 6]) {
    const { admin, tables } = fakeAdmin({}, { failCount })
    await assert.rejects(reserve(admin, freeQuota(2)), /timeout/)
    assert.deepEqual(tables.menu_scan_usage.map((r) => r.counted), [false], `count ${failCount}`)
  }
})

test("the app's id is stored on the row; anything else is left out", async () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
  assert.equal(scanIdFrom(id.toUpperCase()), id)
  for (const raw of [undefined, null, '', 'x', 7, {}, [id], `${id} `, `${id}0`]) assert.equal(scanIdFrom(raw), null, String(raw))
  const { admin, tables } = fakeAdmin()
  await reserveScan(admin, 'u1', 'menu_scan_usage', freeQuota(5), 'pro_required', 'quota_exceeded', id)
  await reserve(admin, freeQuota(5))
  assert.deepEqual(tables.menu_scan_usage.map((r) => r.client_ref), [id, undefined])
})
