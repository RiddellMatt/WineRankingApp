import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import type { TrialStore } from './proTrial.ts'

/**
 * Trial bookkeeping must never block granting or revoking Pro, so failures
 * (for example, a migration not yet applied) are logged and swallowed.
 */
async function quietly(label: string, run: () => PromiseLike<{ error: { message: string } | null }>) {
  try {
    const { error } = await run()
    if (error) console.warn(`${label} skipped: ${error.message}`)
  } catch (err) {
    console.warn(`${label} skipped: ${String(err)}`)
  }
}

export async function recordTrialStart(
  admin: SupabaseClient,
  userId: string,
  store: TrialStore,
  endsAt: Date,
): Promise<void> {
  const now = new Date().toISOString()
  await quietly('recordTrialStart', () =>
    admin.from('pro_trials').upsert(
      {
        user_id: userId,
        store,
        // A new trial replaces any earlier row in full, so an old reminder
        // stamp cannot silence this trial's reminder.
        started_at: now,
        ends_at: endsAt.toISOString(),
        cancelled_at: null,
        converted_at: null,
        reminder_sent_at: null,
        updated_at: now,
      },
      { onConflict: 'user_id', ignoreDuplicates: false },
    ),
  )
}

/** Returns true the first time a trial is marked converted. */
export async function markTrialConverted(admin: SupabaseClient, userId: string): Promise<boolean> {
  const now = new Date().toISOString()
  try {
    const { data, error } = await admin
      .from('pro_trials')
      .update({ converted_at: now, updated_at: now })
      .eq('user_id', userId)
      .is('converted_at', null)
      .select('user_id')
    if (error) {
      console.warn(`markTrialConverted skipped: ${error.message}`)
      return false
    }
    return (data?.length ?? 0) > 0
  } catch (err) {
    console.warn(`markTrialConverted skipped: ${String(err)}`)
    return false
  }
}

export async function markTrialCancelled(
  admin: SupabaseClient,
  userId: string,
  cancelled: boolean,
): Promise<void> {
  const now = new Date().toISOString()
  await quietly('markTrialCancelled', () =>
    admin
      .from('pro_trials')
      .update({ cancelled_at: cancelled ? now : null, updated_at: now })
      .eq('user_id', userId)
      .is('converted_at', null),
  )
}
