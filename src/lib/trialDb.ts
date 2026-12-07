import { getSupabase } from './supabase'

export interface MyTrial {
  store: string
  endsAt: string
  cancelledAt: string | null
  convertedAt: string | null
}

/** The signed-in account's free trial, if it ever started one. Null when none or unreadable. */
export async function fetchMyTrial(userId: string): Promise<MyTrial | null> {
  try {
    const { data, error } = await getSupabase()
      .from('pro_trials')
      .select('store, ends_at, cancelled_at, converted_at')
      .eq('user_id', userId)
      .maybeSingle()
    if (error || !data) return null
    return {
      store: data.store as string,
      endsAt: data.ends_at as string,
      cancelledAt: (data.cancelled_at as string | null) ?? null,
      convertedAt: (data.converted_at as string | null) ?? null,
    }
  } catch {
    return null
  }
}
