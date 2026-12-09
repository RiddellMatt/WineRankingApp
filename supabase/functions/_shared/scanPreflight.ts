import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { resolveScanAllowance, usageCountedSince } from './scanQuota.ts'

export class ScanPreflightError extends Error {
  code: string

  constructor(message: string, code: string) {
    super(message)
    this.name = 'ScanPreflightError'
    this.code = code
  }
}

export interface ScanQuotaResult {
  count: number
  limit: number
}

export async function assertProAndScanQuota(
  admin: SupabaseClient,
  userId: string,
  usageTable: 'label_scan_usage' | 'menu_scan_usage',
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
  const tables: ('label_scan_usage' | 'menu_scan_usage')[] = isPro
    ? [usageTable]
    : ['label_scan_usage', 'menu_scan_usage']
  const counts = await Promise.all(
    tables.map(async (table) => {
      let usageQuery = admin
        .from(table)
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
      if (since) usageQuery = usageQuery.gte('created_at', since)
      const { count, error } = await usageQuery
      if (error) throw new Error(error.message)
      return count ?? 0
    }),
  )

  const used = counts.reduce((a, b) => a + b, 0)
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

  return { count: used, limit: allowance.limit }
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