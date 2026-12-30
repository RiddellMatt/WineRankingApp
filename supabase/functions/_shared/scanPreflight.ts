import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import {
  DAILY_SCAN_ATTEMPTS,
  reservationAllowed,
  resolveScanAllowance,
  usageCountedSince,
} from './scanQuota.ts'

export class ScanPreflightError extends Error {
  code: string

  constructor(message: string, code: string) {
    super(message)
    this.name = 'ScanPreflightError'
    this.code = code
  }
}

type UsageTable = 'label_scan_usage' | 'menu_scan_usage'

export interface ScanQuotaResult {
  count: number
  limit: number
  isPro: boolean
  /** The tables and window the quota counts, so a reservation can recheck them. */
  tables: UsageTable[]
  since: string | null
}

/** Counts a user's usage rows; only counted ones unless `countedOnly` is false. */
async function countUsage(
  admin: SupabaseClient,
  userId: string,
  tables: UsageTable[],
  options: { since?: string | null; before?: string; countedOnly?: boolean },
): Promise<number> {
  const counts = await Promise.all(
    tables.map(async (table) => {
      let query = admin
        .from(table)
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
      if (options.countedOnly !== false) query = query.eq('counted', true)
      if (options.since) query = query.gte('created_at', options.since)
      if (options.before) query = query.lt('created_at', options.before)
      const { count, error } = await query
      if (error) throw new Error(error.message)
      return count ?? 0
    }),
  )
  return counts.reduce((a, b) => a + b, 0)
}

export async function assertProAndScanQuota(
  admin: SupabaseClient,
  userId: string,
  usageTable: UsageTable,
  monthlyLimit: number,
  proRequiredCode: string,
  quotaExceededCode: string,
  freeAllowance = 0,
): Promise<ScanQuotaResult> {
  const profile = await loadScanEntitlement(admin, userId)

  const until = profile.pro_until ? Date.parse(profile.pro_until) : Number.NaN
  const invitePro = Number.isFinite(until) && until > Date.now()
  const isPro = Boolean(profile.is_pro) || invitePro
  const usage = usageTable === 'menu_scan_usage' ? 'menu' : 'label'
  // Referral bonus scans add to the free allowance.
  const bonus = isPro ? 0 : Math.max(0, profile.bonus_menu_scans ?? 0)
  const since = usageCountedSince({ isPro, usage })

  // Pro counts this kind of scan this month; free counts every AI scan ever,
  // label and menu together, against one shared allowance.
  const tables: UsageTable[] = isPro
    ? [usageTable]
    : ['label_scan_usage', 'menu_scan_usage']
  const used = await countUsage(admin, userId, tables, { since })
  const allowance = resolveScanAllowance({
    isPro,
    used,
    monthlyLimit,
    freeAllowance: freeAllowance + bonus,
  })
  if (!allowance.allowed) {
    throw new ScanPreflightError(
      allowance.code === 'quota_exceeded' ? 'Quota exceeded' : 'Pro required',
      allowance.code === 'quota_exceeded' ? quotaExceededCode : proRequiredCode,
    )
  }

  return { count: used, limit: allowance.limit, isPro, tables, since }
}

/**
 * Free and guest scans across every account in any 24 hours. New guest
 * accounts each get free scans, so without an overall cap a script that keeps
 * signing up could run up the Gemini bill. Pro scans don't count. Set
 * `FREE_SCAN_DAILY_CAP` in the function secrets to change it.
 */
export const DEFAULT_FREE_SCAN_DAILY_CAP = 400

export function freeScanDailyCap(): number {
  const raw = Number(typeof Deno === 'undefined' ? undefined : Deno.env.get('FREE_SCAN_DAILY_CAP'))
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_FREE_SCAN_DAILY_CAP
}

export function freeScanCapAllows(usedToday: number, cap: number): boolean {
  return usedToday < cap
}

/** Free scans in both usage tables since `since`, or null when the column isn't there yet. */
async function countFreeScansToday(admin: SupabaseClient, since: string): Promise<number | null> {
  const counts = await Promise.all(
    (['label_scan_usage', 'menu_scan_usage'] as UsageTable[]).map(async (table) => {
      const { count, error } = await admin
        .from(table)
        .select('*', { count: 'exact', head: true })
        .eq('free', true)
        .gte('created_at', since)
      if (error) return null
      return count ?? 0
    }),
  )
  if (counts.some((c) => c === null)) return null
  return (counts as number[]).reduce((a, b) => a + b, 0)
}

export interface ScanReservation {
  /** Marks the scan as not used up: a failed or empty scan. Safe to call twice. */
  release: () => Promise<void>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The app's id for this scan, or null: builds before #957 send none, and anything else isn't one. */
export function scanIdFrom(raw: unknown): string | null {
  return typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : null
}

/** The database doesn't have this column yet: PostgREST's own answer, or Postgres's. */
function lacksColumn(error: { code?: string; message: string }, column: string): boolean {
  return (error.code === 'PGRST204' || error.code === '42703') && error.message.includes(column)
}

/**
 * Holds a scan before Gemini is called, so parallel requests can't all pass
 * the quota check. Inserts a counted usage row, then lets it through only if
 * fewer than `limit` counted rows came before it. Every attempt, counted or
 * not, also counts toward a daily cap, which bounds what retries can cost.
 * `scanId` goes on the row, so that the app can give back a scan it couldn't
 * show (`return_scan`, #957).
 */
export async function reserveScan(
  admin: SupabaseClient,
  userId: string,
  usageTable: UsageTable,
  quota: ScanQuotaResult,
  proRequiredCode: string,
  quotaExceededCode: string,
  scanId: string | null = null,
): Promise<ScanReservation> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const attempts = await countUsage(admin, userId, ['label_scan_usage', 'menu_scan_usage'], {
    since: dayAgo,
    countedOnly: false,
  })
  if (attempts >= DAILY_SCAN_ATTEMPTS) {
    throw new ScanPreflightError('Too many scans today', 'rate_limited')
  }

  const free = !quota.isPro
  if (free) {
    const used = await countFreeScansToday(admin, dayAgo)
    if (used !== null && !freeScanCapAllows(used, freeScanDailyCap())) {
      throw new ScanPreflightError('Free scan cap reached', 'free_scans_busy')
    }
  }

  const insert = (row: Record<string, unknown>) =>
    admin.from(usageTable).insert(row).select('id, created_at').single()
  const row = { user_id: userId, counted: true, free }
  let inserted = await insert(scanId ? { ...row, client_ref: scanId } : row)
  // Before the `client_ref` column's migration, insert without it: the scan runs, and can't be given back.
  if (scanId && inserted.error && lacksColumn(inserted.error, 'client_ref')) inserted = await insert(row)
  // Before the `free` column's migration, insert without it.
  if (inserted.error && /free/.test(inserted.error.message)) {
    inserted = await insert({ user_id: userId, counted: true })
  }
  const { data, error } = inserted
  if (error || !data) throw new Error(error?.message ?? 'Could not reserve a scan')
  const held = data as { id: string; created_at: string }

  let released = false
  const release = async () => {
    if (released) return
    released = true
    const { error: updateError } = await admin
      .from(usageTable)
      .update({ counted: false })
      .eq('id', held.id)
    if (updateError) console.error('scan reservation: release failed', updateError.message)
  }

  let before: number
  try {
    before = await countUsage(admin, userId, quota.tables, {
      since: quota.since,
      before: held.created_at,
    })
  } catch (e) {
    // The scan won't run, so it can't stay held (#957).
    await release()
    throw e
  }
  if (!reservationAllowed(before, quota.limit)) {
    await release()
    throw new ScanPreflightError(
      'Quota exceeded',
      quota.isPro ? quotaExceededCode : proRequiredCode,
    )
  }
  return { release }
}

type ScanEntitlement = {
  is_pro?: boolean | null
  pro_until?: string | null
  bonus_menu_scans?: number | null
}

async function loadScanEntitlement(
  admin: SupabaseClient,
  userId: string,
): Promise<ScanEntitlement> {
  const full = await admin
    .from('profiles')
    .select('is_pro, pro_until, bonus_menu_scans')
    .eq('id', userId)
    .maybeSingle()

  if (!full.error) return full.data ?? {}

  if (/bonus_menu_scans/.test(full.error.message)) {
    const mid = await admin
      .from('profiles')
      .select('is_pro, pro_until')
      .eq('id', userId)
      .maybeSingle()
    if (mid.error && /pro_until/.test(mid.error.message)) {
      const basic = await admin.from('profiles').select('is_pro').eq('id', userId).maybeSingle()
      if (basic.error) throw new Error(basic.error.message)
      return basic.data ?? {}
    }
    if (mid.error) throw new Error(mid.error.message)
    return mid.data ?? {}
  }

  if (/pro_until/.test(full.error.message)) {
    const basic = await admin.from('profiles').select('is_pro').eq('id', userId).maybeSingle()
    if (basic.error) throw new Error(basic.error.message)
    return basic.data ?? {}
  }

  throw new Error(full.error.message)
}