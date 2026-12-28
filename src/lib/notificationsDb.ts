import type { PostgrestError } from '@supabase/supabase-js'
import type { MilestoneActivityEventType, WineActivityEventType } from './activityFeed'
import type { BadgeTier } from './badges'
import { tierLabel } from './badges'
import { friendDisplayLabel, friendProfileFromRow, type FriendProfile } from './friendsDb'
import { fetchProfilesByIds } from './profileDb'
import type { ReactionType } from './activityReactions'
import { getSupabase } from './supabase'

export type NotificationType =
  | 'reaction'
  | 'friend_request'
  | 'friend_accepted'
  | 'friend_badge_unlock'
  | 'friend_journey_complete'
  | 'wine_with_friend'
  | 'referral_qualified'
  | 'referral_joined'

export interface WineReactionPayload {
  reaction_type: ReactionType
  wine_id: string
  wine_name: string
  event_type: WineActivityEventType
}

/** A reaction to a badge or journey. `wine_name` is only for app versions that don't know milestones. */
export interface MilestoneReactionPayload {
  reaction_type: ReactionType
  event_type: MilestoneActivityEventType
  milestone_event_id: string
  milestone_title?: string | null
  wine_name: string
}

export type ReactionNotificationPayload = WineReactionPayload | MilestoneReactionPayload

export interface FriendshipNotificationPayload {
  friendship_id: string
}

export interface FriendBadgeUnlockPayload {
  badge_id: string
  badge_title: string
  badge_icon: string
  tier: BadgeTier
  previous_tier?: BadgeTier
}

export interface FriendJourneyCompletePayload {
  journey_id: string
  journey_title: string
  journey_icon: string
}

export interface WineWithFriendPayload {
  wine_id: string
  wine_name: string
  winery?: string
}

export type NotificationPayload =
  | ReactionNotificationPayload
  | FriendshipNotificationPayload
  | FriendBadgeUnlockPayload
  | FriendJourneyCompletePayload
  | WineWithFriendPayload

export interface AppNotification {
  id: string
  type: NotificationType
  actor: FriendProfile | null
  payload: NotificationPayload
  readAt: string | null
  createdAt: string
}

interface NotificationRow {
  id: string
  recipient_id: string
  actor_id: string | null
  type: NotificationType
  payload: NotificationPayload
  read_at: string | null
  created_at: string
}

const REACTION_EMOJI: Record<ReactionType, string> = {
  cheers: '🥂',
  fire: '🔥',
  nice: '👏',
}

export function isMissingNotificationsTable(error: PostgrestError | null): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /notifications/i.test(error.message ?? '')
  )
}

export function notificationMessage(n: AppNotification): string {
  const name = n.actor ? friendDisplayLabel(n.actor, 'Someone') : 'Someone'
  switch (n.type) {
    case 'reaction': {
      const p = n.payload as ReactionNotificationPayload
      const emoji = REACTION_EMOJI[p.reaction_type] ?? '✨'
      if (p.event_type === 'badge_unlock' || p.event_type === 'journey_complete') {
        const noun = p.event_type === 'badge_unlock' ? 'badge' : 'journey'
        const title = typeof p.milestone_title === 'string' ? p.milestone_title.trim() : ''
        return `${name} reacted ${emoji} to your ${title ? `${title} ` : ''}${noun}`
      }
      const verb = p.event_type === 'saved_to_try' ? 'want-to-try save' : 'wine log'
      return `${name} reacted ${emoji} to your ${verb} — ${p.wine_name}`
    }
    case 'friend_request':
      return `${name} sent you a friend request`
    case 'friend_accepted':
      return `${name} accepted your friend request`
    case 'friend_badge_unlock': {
      const p = n.payload as FriendBadgeUnlockPayload
      const icon = p.badge_icon ?? '🏅'
      return `${name} earned ${icon} ${p.badge_title} — ${tierLabel(p.tier)}`
    }
    case 'friend_journey_complete': {
      const p = n.payload as FriendJourneyCompletePayload
      const icon = p.journey_icon ?? '🧭'
      return `${name} completed ${icon} ${p.journey_title}`
    }
    case 'wine_with_friend': {
      const p = n.payload as WineWithFriendPayload
      return `${name} tried ${p.wine_name} with you`
    }
    case 'referral_joined':
      return `${name} joined with your invite. You get a month of Pro when they subscribe.`
    case 'referral_qualified': {
      const role = (n.payload as { role?: string }).role
      if (role === 'invited') {
        return `${name}'s invite counted. You have extra free AI scans.`
      }
      return `${name} rated a wine with your invite. You get a month of Pro when they subscribe.`
    }
    default:
      return 'New notification'
  }
}

export function notificationFriendsTab(n: AppNotification): 'feed' | 'manage' {
  switch (n.type) {
    case 'friend_request':
    case 'friend_accepted':
    case 'referral_qualified':
    case 'referral_joined':
      return 'manage'
    default:
      return 'feed'
  }
}

export async function fetchNotifications(limit = 40): Promise<AppNotification[]> {
  const { data, error } = await getSupabase()
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    if (isMissingNotificationsTable(error)) return []
    throw error
  }

  const rows = (data ?? []) as NotificationRow[]
  const actorIds = [
    ...new Set(rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id))),
  ]

  const profiles = new Map<string, FriendProfile>()
  if (actorIds.length > 0) {
    const profileRows = await fetchProfilesByIds(actorIds)
    for (const row of profileRows) {
      profiles.set(row.id, friendProfileFromRow(row))
    }
  }

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    actor: row.actor_id ? profiles.get(row.actor_id) ?? null : null,
    payload: row.payload,
    readAt: row.read_at,
    createdAt: row.created_at,
  }))
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const { count, error } = await getSupabase()
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .is('read_at', null)

  if (error) {
    if (isMissingNotificationsTable(error)) return 0
    throw error
  }
  return count ?? 0
}

/** The read mark is the only field the app may change (20270108_notification_read_mark.sql, #817); another one needs its own grant. */
export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await getSupabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

export async function markAllNotificationsRead(): Promise<void> {
  const { error } = await getSupabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null)
  if (error) throw error
}

export function formatNotificationTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60_000)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
