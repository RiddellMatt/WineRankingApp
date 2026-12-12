import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_FREE_SCAN_DAILY_CAP,
  freeScanCapAllows,
  reserveScan,
  ScanPreflightError,
  type ScanQuotaResult,
} from '../supabase/functions/_shared/scanPreflight'
import { DAILY_SCAN_ATTEMPTS, reservationAllowed } from '../supabase/functions/_shared/scanQuota'

type Row = { id: string; user_id: string; created_at: string; counted: boolean }

/** Just enough of the Supabase client for the usage tables, in memory. */
function fakeAdmin(seed: Partial<Record<string, Row[]>> = {}) {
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
          then: (done: (res: { count: number; error: null }) => void) =>
            tick().then(() => done({ count: rows.filter((r) => filters.every((f) => f(r))).length, error: null })),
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
