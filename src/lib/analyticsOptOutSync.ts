import type { User } from '@supabase/supabase-js'
import { isAnalyticsOptedOut } from './analytics'
import { getSupabase } from './supabase'

/**
 * The opt-out lives on the device, but a few events (trial converted or
 * cancelled) are sent by the server. Mirroring the switch to the account
 * metadata lets the server skip people who turned analytics off.
 */
export async function saveAnalyticsOptOutToAccount(optOut: boolean): Promise<void> {
  try {
    await getSupabase().auth.updateUser({ data: { analytics_opt_out: optOut } })
  } catch (err) {
    console.warn('Saving the analytics choice to the account failed:', err)
  }
}

/** On sign-in: an opt-out on this device also covers the account. Never turns it back on. */
export function syncAnalyticsOptOut(user: User): void {
  if (!isAnalyticsOptedOut()) return
  if (user.user_metadata?.analytics_opt_out === true) return
  void saveAnalyticsOptOutToAccount(true)
}
