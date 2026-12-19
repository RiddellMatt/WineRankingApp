import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

/**
 * Wrong Pro codes allowed per account in any 24 hours. Codes are a fixed list
 * (table promo_codes), so without a cap a signed-in account could guess them.
 */
export const REDEEM_FAILED_ATTEMPTS_PER_DAY = 5

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whether an attempt may be checked: `failedUpToMine` counts this account's
 * unsuccessful attempts in the last 24 hours, this one included. Counting by
 * row id means only the first few of a parallel burst get through.
 */
export function redeemAttemptAllowed(failedUpToMine: number): boolean {
  return failedUpToMine <= REDEEM_FAILED_ATTEMPTS_PER_DAY
}

export type RedeemReservation =
  | { allowed: true; markSucceeded: () => Promise<void> }
  | { allowed: false }

/**
 * Records an attempt before the code is checked. If the attempts table is
 * missing or the insert fails, the attempt is let through and the error is
 * returned so the caller can report it: losing the cap is better than
 * blocking a real code.
 */
export async function reserveRedeemAttempt(
  admin: SupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<RedeemReservation & { error?: unknown }> {
  const { data, error } = await admin
    .from('pro_code_attempts')
    .insert({ user_id: userId })
    .select('id')
    .single()
  if (error || !data) {
    return { allowed: true, markSucceeded: async () => {}, error: error ?? 'no row returned' }
  }
  const id = (data as { id: number }).id

  const { count, error: countError } = await admin
    .from('pro_code_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('succeeded', false)
    .gte('created_at', new Date(now.getTime() - DAY_MS).toISOString())
    .lte('id', id)
  if (countError) {
    return { allowed: true, markSucceeded: async () => {}, error: countError }
  }

  if (!redeemAttemptAllowed(count ?? 0)) return { allowed: false }
  return {
    allowed: true,
    markSucceeded: async () => {
      await admin.from('pro_code_attempts').update({ succeeded: true }).eq('id', id)
    },
  }
}
