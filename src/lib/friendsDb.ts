import { FunctionsFetchError } from '@supabase/supabase-js'
import { failureMessage } from './feedback'
import { readFunctionError } from './functionError'
import { getSupabase, type FriendProfileRow, type FriendshipRow } from './supabase'
import { fetchProfilesByIds } from './profileDb'

export interface FriendProfile {
  id: string
  displayName: string
  avatarUrl?: string
}

export interface Friendship {
  id: string
  requesterId: string
  addresseeId: string
  status: FriendshipRow['status']
  createdAt: string
  /** The other person in the relationship (not the current user). */
  friend?: FriendProfile
}

export function friendProfileFromRow(row: FriendProfileRow): FriendProfile {
  return {
    id: row.id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? undefined,
  }
}

/** The name shown for someone in friends screens. */
export function friendDisplayLabel(
  friend: FriendProfile | undefined,
  fallback = 'Someone',
): string {
  return friend?.displayName.trim() || fallback
}

/** Past the daily number of lookups the find-friend function allows an account. */
export const FRIEND_LOOKUP_LIMIT_MESSAGE = 'Too many tries. Try again tomorrow.'

/** Past the number of sent requests the server lets wait for an answer (20270107_notification_limits.sql). */
export const WAITING_REQUESTS_MESSAGE = 'You have a lot of requests waiting. Cancel some, then try again.'

/** What to show when a friend request couldn't be sent. */
export function friendRequestFailureMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code
  if (code === 'rate_limited') return FRIEND_LOOKUP_LIMIT_MESSAGE
  if (code === 'PT429') return WAITING_REQUESTS_MESSAGE
  return failureMessage("Couldn't send the request.", error)
}

/** Counted and limited on the server (supabase/functions/find-friend). */
export async function findProfileByEmail(email: string): Promise<FriendProfile | null> {
  const { data, error } = await getSupabase().functions.invoke<{ profile: FriendProfileRow | null }>('find-friend', {
    body: { email: email.trim() },
  })
  if (error) {
    // The dropped request itself, so the message can say it's the connection.
    if (error instanceof FunctionsFetchError) throw error.context ?? error
    const { message, code } = await readFunctionError(error, data)
    throw Object.assign(new Error(message), { code })
  }
  return data?.profile ? friendProfileFromRow(data.profile) : null
}

export async function fetchFriendships(userId: string): Promise<Friendship[]> {
  const { data, error } = await getSupabase()
    .from('friendships')
    .select('*')
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
    .order('created_at', { ascending: false })
  if (error) throw error

  const rows = data as FriendshipRow[]
  const otherIds = [
    ...new Set(rows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id))),
  ]

  const profiles = new Map<string, FriendProfile>()
  if (otherIds.length > 0) {
    const profileRows = await fetchProfilesByIds(otherIds)
    for (const p of profileRows) {
      profiles.set(p.id, friendProfileFromRow(p))
    }
  }

  return rows.map((r) => {
    const otherId = r.requester_id === userId ? r.addressee_id : r.requester_id
    return {
      id: r.id,
      requesterId: r.requester_id,
      addresseeId: r.addressee_id,
      status: r.status,
      createdAt: r.created_at,
      friend: profiles.get(otherId),
    }
  })
}

/** Returns the request's id. */
export async function sendFriendRequest(addresseeId: string): Promise<string> {
  const { data: { user } } = await getSupabase().auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { data, error } = await getSupabase()
    .from('friendships')
    .insert({ requester_id: user.id, addressee_id: addresseeId, status: 'pending' })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function respondToRequest(
  friendshipId: string,
  status: 'accepted' | 'declined',
): Promise<void> {
  const { error } = await getSupabase()
    .from('friendships')
    .update({ status })
    .eq('id', friendshipId)
  if (error) throw error
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  const { error } = await getSupabase().from('friendships').delete().eq('id', friendshipId)
  if (error) throw error
}

export async function fetchProfile(userId: string): Promise<FriendProfile | null> {
  const rows = await fetchProfilesByIds([userId])
  return rows[0] ? friendProfileFromRow(rows[0]) : null
}

/** Current status of each friendship, for requests shown outside the Friends tab. */
export async function fetchFriendshipStatuses(
  ids: string[],
): Promise<Map<string, Friendship['status']>> {
  const statuses = new Map<string, Friendship['status']>()
  if (ids.length === 0) return statuses
  const { data, error } = await getSupabase().from('friendships').select('id, status').in('id', ids)
  if (error) throw error
  for (const row of (data ?? []) as { id: string; status: Friendship['status'] }[]) {
    statuses.set(row.id, row.status)
  }
  return statuses
}
