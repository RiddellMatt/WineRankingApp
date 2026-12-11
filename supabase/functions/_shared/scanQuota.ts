/**
 * Free signed-in accounts can run this many AI scans, ever, before Pro.
 * One shared allowance for label, menu and shelf scans.
 */
export const FREE_AI_SCANS = 5

/**
 * Guests (anonymous accounts) get part of that allowance. Saving the account
 * unlocks the rest, so reinstalling to farm scans gains little.
 */
export const GUEST_AI_SCANS = 2

/** Lifetime free AI scans for a free account, guest or saved. */
export function freeAiScansFor(isGuest: boolean): number {
  return isGuest ? GUEST_AI_SCANS : FREE_AI_SCANS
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

export type ScanUsageKind = 'menu' | 'label'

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
