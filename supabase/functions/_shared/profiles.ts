import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

export async function grantPro(
  admin: SupabaseClient,
  userId: string,
  opts: {
    /** Webhooks for a deleted account should succeed without recreating the profile. */
    allowMissing?: boolean
    /**
     * The referrer is rewarded when the friend pays. A free trial grants Pro
     * without payment, so trial grants pass false and the conversion pays it.
     */
    rewardReferrer?: boolean
  } = {},
): Promise<boolean> {
  const { data, error } = await admin
    .from('profiles')
    .update({ is_pro: true })
    .eq('id', userId)
    .select('id')
  if (error) throw error
  if (!data?.length) {
    if (opts.allowMissing) return false
    throw new Error(`No profile row for user ${userId}`)
  }
  if (opts.rewardReferrer !== false) await rewardReferrerOnPayment(admin, userId)
  return true
}

/**
 * Banked invite days start when paid Pro ends.
 * Keep the day math aligned with endPaidSubscription in src/lib/referrals.ts.
 */
function endPaidProPatch(profile: {
  pro_until?: string | null
  bonus_pro_days?: number | null
}): { is_pro: false; pro_until?: string; bonus_pro_days?: number } {
  const bonus = profile.bonus_pro_days ?? 0
  const patch: { is_pro: false; pro_until?: string; bonus_pro_days?: number } = {
    is_pro: false,
  }
  if (bonus > 0) {
    const existing = profile.pro_until ? Date.parse(profile.pro_until) : Number.NaN
    const base = Math.max(Number.isFinite(existing) ? existing : 0, Date.now())
    patch.pro_until = new Date(base + bonus * 24 * 60 * 60 * 1000).toISOString()
    patch.bonus_pro_days = 0
  }
  return patch
}

/** End paid Pro for a user. Banked invite days carry on as pro_until. */
export async function revokePro(admin: SupabaseClient, userId: string): Promise<void> {
  const { data, error } = await admin
    .from('profiles')
    .select('id, pro_until, bonus_pro_days')
    .eq('id', userId)
    .maybeSingle()

  if (error) {
    if (/pro_until|bonus_pro_days/.test(error.message)) {
      const { error: fallback } = await admin
        .from('profiles')
        .update({ is_pro: false })
        .eq('id', userId)
      if (fallback) throw fallback
      return
    }
    throw error
  }
  if (!data?.id) return

  const { error: updateError } = await admin
    .from('profiles')
    .update(endPaidProPatch(data))
    .eq('id', data.id)
  if (updateError) throw updateError
}

/** Once-only. A missing migration must not undo the Pro grant. */
async function rewardReferrerOnPayment(admin: SupabaseClient, userId: string): Promise<void> {
  const { error } = await admin.rpc('reward_referrer_on_payment', { friend: userId })
  if (error) {
    console.warn(`referral reward skipped for ${userId}: ${error.message}`)
  }
}
