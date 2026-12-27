import type { ActivityEvent } from './activityFeed'
import type { BlockedPerson } from './blocksDb'
import type { FriendsRead } from './friendCircle'
import type { Friendship } from './friendsDb'

/**
 * What Social lists: friendships, and the people this person blocked. The two are
 * numbered apart, because a return from the background reads only the first.
 */
export interface FriendLists {
  /** The read the friendships came from. 0 until one has answered. */
  friendsAt: number
  friendships: readonly Friendship[]
  /** The read the blocks came from, or the last block or unblock on this phone. */
  blocksAt: number
  blocked: readonly BlockedPerson[]
}

export const NO_FRIEND_LISTS: FriendLists = { friendsAt: 0, friendships: [], blocksAt: 0, blocked: [] }

/** An answer, without `blocked` when only friendships were read. Each half counts only when it is newer. */
export function withLists(
  lists: FriendLists,
  read: FriendsRead,
  friendships: readonly Friendship[],
  blocked?: readonly BlockedPerson[],
): FriendLists {
  let next = lists
  if (read.at > lists.friendsAt) next = { ...next, friendsAt: read.at, friendships }
  if (blocked && read.at > lists.blocksAt) next = { ...next, blocksAt: read.at, blocked }
  return next
}

/** The server accepted a block. `at` is numbered like a read. */
export function withBlocked(lists: FriendLists, person: BlockedPerson, at: number): FriendLists {
  return { ...lists, blocksAt: at, blocked: [person, ...lists.blocked.filter((p) => p.id !== person.id)] }
}

/** The server accepted an unblock: an answer asked for before it can't list them as blocked again. */
export function withUnblocked(lists: FriendLists, personId: string, at: number): FriendLists {
  return { ...lists, blocksAt: at, blocked: lists.blocked.filter((p) => p.id !== personId) }
}

export function otherPersonId(friendship: Friendship, userId: string): string {
  return friendship.friend?.id ?? (friendship.requesterId === userId ? friendship.addresseeId : friendship.requesterId)
}

/** The friendships to show: none with someone blocked or removed on this phone after they were read. */
export function shownFriendships(lists: FriendLists, userId: string, gone: ReadonlyMap<string, number>): Friendship[] {
  return lists.friendships.filter((f) => (gone.get(otherPersonId(f, userId)) ?? 0) <= lists.friendsAt)
}

/** The server accepted a cancelled request: an answer asked for before it can't bring the row back. */
export function withoutRequest(
  lists: FriendLists,
  requestId: string,
  at: number,
  userId: string,
  gone: ReadonlyMap<string, number>,
): FriendLists {
  const friendships = shownFriendships(lists, userId, gone).filter((f) => f.id !== requestId)
  return { ...lists, friendsAt: at, friendships }
}

export function acceptedFriendIds(friendships: readonly Friendship[], userId: string): string[] {
  return friendships.filter((f) => f.status === 'accepted').map((f) => otherPersonId(f, userId))
}

/** The feed's one rule: only posts by people who are friends now, whatever a feed read said or failed to say (#755). */
export function postsByFriends(posts: readonly ActivityEvent[], friendIds: readonly string[]): ActivityEvent[] {
  const friends = new Set(friendIds)
  return posts.filter((post) => friends.has(post.actor.id))
}

/**
 * What an action wants to do with Social's message line once its requests have answered: say it
 * worked, say it failed, or clear an older failure.
 */
export type LineWrite = 'success' | 'failure' | 'clear'

/**
 * Whether a result may write the line. Call once per action, when the person takes it; ask the
 * returned check before each write. A failure is always said. A success gives way to a newer
 * action, and clearing gives way to a newer action or to a failure said since this one was taken.
 */
export function messageLine(): () => (write: LineWrite) => boolean {
  let latest = 0
  let failures = 0
  return () => {
    const mine = ++latest
    const failuresBefore = failures
    return (write) => {
      if (write === 'failure') {
        failures++
        return true
      }
      return mine === latest && (write === 'success' || failures === failuresBefore)
    }
  }
}
