/**
 * Free AI scans are lifetime allowances, one per kind of scan. Wine-list and
 * shelf scans get their own, so logging bottles with label scans can't use up
 * the scans that show what Pro does at the table. Referral bonus scans add to
 * the wine-list allowance.
 */
export const FREE_MENU_SCANS = 3
export const FREE_LABEL_SCANS = 2

/**
 * Guests (anonymous accounts) get part of each allowance. Saving the account
 * unlocks the rest, so reinstalling to farm scans gains little. A guest's
 * label scans fall back to the on-device reader.
 */
export const GUEST_MENU_SCANS = 2
export const GUEST_LABEL_SCANS = 0

export type ScanUsageKind = 'menu' | 'label'

/** Lifetime free AI scans of one kind for a free account, guest or saved. */
export function freeScansFor(kind: ScanUsageKind, isGuest: boolean): number {
  if (kind === 'menu') return isGuest ? GUEST_MENU_SCANS : FREE_MENU_SCANS
  return isGuest ? GUEST_LABEL_SCANS : FREE_LABEL_SCANS
}

/** Scans a guest gains of one kind by saving the account. */
export function scansGainedBySaving(kind: ScanUsageKind): number {
  return freeScansFor(kind, false) - freeScansFor(kind, true)
}

/**
 * Scan attempts per account in any 24 hours, label and menu together, counting
 * failed and empty scans. Each attempt is a paid Gemini call, so this bounds
 * what one account can cost even when its scans don't use up its quota.
 */
export const DAILY_SCAN_ATTEMPTS = 40

/**
 * Whether a reserved scan may go ahead: `before` is the counted scans that
 * were reserved ahead of it, so only the first `limit` of a burst get through.
 */
export function reservationAllowed(before: number, limit: number): boolean {
  return before < limit
}

/**
 * Free scans are lifetime. Pro scans reset on the first UTC day of the month.
 * A null return means count every row for that user.
 */
export function usageCountedSince(input: {
  isPro: boolean
  usage: ScanUsageKind
  now?: Date
}): string | null {
  if (!input.isPro) return null
  const now = input.now ?? new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

export function resolveScanAllowance(input: {
  isPro: boolean
  used: number
  monthlyLimit: number
  freeAllowance?: number
}): { allowed: boolean; limit: number; code?: 'pro_required' | 'quota_exceeded' } {
  const freeAllowance = input.freeAllowance ?? 0
  if (!input.isPro && freeAllowance <= 0) {
    return { allowed: false, limit: 0, code: 'pro_required' }
  }
  const limit = input.isPro ? input.monthlyLimit : freeAllowance
  if (input.used >= limit) {
    return {
      allowed: false,
      limit,
      code: input.isPro ? 'quota_exceeded' : 'pro_required',
    }
  }
  return { allowed: true, limit }
}
