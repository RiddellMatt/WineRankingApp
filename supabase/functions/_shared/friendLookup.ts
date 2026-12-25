import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

/** What someone adding a friend sees of the account they found. */
export interface FoundFriend {
  id: string
  display_name: string
  avatar_url: string | null
}

export interface FriendLookupAnswer {
  status: number
  body: { profile: FoundFriend | null } | { error: string; code?: string }
}

/**
 * Finds an account by its exact email, for someone adding a friend. Each try is
 * counted by its own request, saved before the lookup starts, and the lookup
 * runs only after a clear yes (20261226_friend_profiles_and_lookup_limit.sql
 * has the number). Unlike a Pro code, a try that can't be counted is refused.
 * Guests can't send friend requests, so they can't look anyone up.
 */
export async function lookUpFriend(
  admin: SupabaseClient,
  user: { id: string; is_anonymous?: boolean },
  email: unknown,
): Promise<FriendLookupAnswer> {
  if (user.is_anonymous) return { status: 403, body: { error: 'Sign in required.', code: 'auth_required' } }
  const wanted = typeof email === 'string' ? email.trim() : ''
  if (!wanted) return { status: 200, body: { profile: null } }

  const { data: allowed, error: countError } = await admin.rpc('count_friend_lookup', { p_user: user.id })
  if (countError) throw countError
  if (allowed !== true) {
    return { status: 429, body: { error: 'Too many tries. Try again tomorrow.', code: 'rate_limited' } }
  }

  const { data, error } = await admin.rpc('friend_lookup_result', { p_user: user.id, p_email: wanted })
  if (error) throw error
  const found = (data as FoundFriend[] | null)?.[0]
  return {
    status: 200,
    body: { profile: found ? { id: found.id, display_name: found.display_name, avatar_url: found.avatar_url } : null },
  }
}
