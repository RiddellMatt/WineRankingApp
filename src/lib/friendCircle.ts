import type { FriendWine } from './friendRatings'
import type { Friendship } from './friendsDb'
import { friendNameMapFromProfiles } from './wineWithFriends'
import type { Wine } from '../types'

/**
 * Whose names and ratings this phone shows: the accepted friends and the wines
 * they rated. Reads overlap and can land in any order, so each one is numbered
 * when it starts, and an older answer never undoes what came after it (#738).
 */
export interface FriendCircle {
  userId: string | null
  /** When the friend list and the wines shown were asked for. */
  listAt: number
  winesAt: number
  /** Blocked or removed on this phone, and when: only a read started later can bring them back. */
  gone: ReadonlyMap<string, number>
  /** By id, with the person themselves as "You". Empty until a list has been read. */
  names: Map<string, string>
  wines: FriendWine[]
  /** The friends whose wines were read, including those with none. */
  winesReadFor: ReadonlySet<string>
}

/** A read of the friend list or of friends' wines, made when it starts. */
export interface FriendsRead {
  userId: string
  at: number
}

/** Nothing known yet about this account. Reads numbered up to `at` don't count for it. */
export function openCircle(userId: string | null, at = 0): FriendCircle {
  return { userId, listAt: at, winesAt: at, gone: new Map(), names: new Map(), wines: [], winesReadFor: new Set() }
}

const goneSince = (circle: FriendCircle, id: string, read: FriendsRead) => (circle.gone.get(id) ?? 0) > read.at

/** Keeps the same array when nobody left, so nothing is matched or drawn again. */
function winesOf(wines: FriendWine[], keep: (id: string) => boolean): FriendWine[] {
  return wines.every((w) => keep(w.friendId)) ? wines : wines.filter((w) => keep(w.friendId))
}

export function withFriendList(circle: FriendCircle, read: FriendsRead, rows: readonly Friendship[]): FriendCircle {
  if (read.userId !== circle.userId || read.at <= circle.listAt) return circle
  const friends = rows.flatMap((f) => (f.status === 'accepted' && f.friend && !goneSince(circle, f.friend.id, read) ? [f.friend] : []))
  const names = friendNameMapFromProfiles(friends)
  names.set(read.userId, 'You')
  return {
    ...circle,
    listAt: read.at,
    names,
    wines: winesOf(circle.wines, (id) => names.has(id)),
    winesReadFor: new Set([...circle.winesReadFor].filter((id) => names.has(id))),
  }
}

export function withFriendWines(
  circle: FriendCircle,
  read: FriendsRead,
  askedFor: readonly string[],
  rows: readonly { userId: string; wine: Wine }[],
): FriendCircle {
  if (read.userId !== circle.userId || read.at <= circle.winesAt) return circle
  const counts = (id: string) => circle.names.has(id) && !goneSince(circle, id, read)
  return {
    ...circle,
    winesAt: read.at,
    wines: rows
      .filter((row) => counts(row.userId))
      .map(({ userId, wine }) => ({ friendId: userId, friendName: circle.names.get(userId) ?? 'A friend', wine })),
    winesReadFor: new Set(askedFor.filter(counts)),
  }
}

/** Blocked or removed, and the server has accepted it. `at` is numbered like a read. */
export function withoutFriend(circle: FriendCircle, userId: string, friendId: string, at: number): FriendCircle {
  if (userId !== circle.userId) return circle
  const names = new Map(circle.names)
  names.delete(friendId)
  return {
    ...circle,
    gone: new Map(circle.gone).set(friendId, at),
    names,
    wines: winesOf(circle.wines, (id) => id !== friendId),
    winesReadFor: new Set([...circle.winesReadFor].filter((id) => id !== friendId)),
  }
}

export function friendIdsOf(circle: FriendCircle): string[] {
  return [...circle.names.keys()].filter((id) => id !== circle.userId)
}

interface Reads {
  fetchFriendships: (userId: string) => Promise<Friendship[]>
  fetchFriendsTriedWines: (friendIds: string[]) => Promise<{ userId: string; wine: Wine }[]>
}

/** Holds the open account's circle and reads what it is missing. A read that fails leaves it as it was. */
export function createFriendCircle({ fetchFriendships, fetchFriendsTriedWines }: Reads) {
  let circle = openCircle(null)
  /** The last number given out. */
  let clock = 0
  const listeners = new Set<() => void>()
  const listListeners = new Set<(read: FriendsRead, rows: readonly Friendship[]) => void>()

  function set(next: FriendCircle) {
    if (next === circle) return
    circle = next
    for (const listener of listeners) listener()
  }

  /** Call before asking the server, so a block made meanwhile wins over the answer. */
  function startRead(userId: string): FriendsRead {
    return { userId, at: ++clock }
  }

  async function readWines(userId: string) {
    const ids = friendIdsOf(circle)
    if (ids.length === 0) return
    const read = startRead(userId)
    try {
      const rows = await fetchFriendsTriedWines(ids)
      set(withFriendWines(circle, read, ids, rows))
    } catch (e) {
      // Scans still work without it. The next friend list read tries again.
      console.warn("Could not load friends' wines", e)
    }
  }

  /**
   * A friend list that arrived. Reads the wines too when some friend's are missing, or when asked to.
   * False when it is out of date and changed nothing.
   */
  function takeList(read: FriendsRead, rows: readonly Friendship[], rereadWines = false): boolean {
    const next = withFriendList(circle, read, rows)
    if (next === circle) return false
    set(next)
    for (const listener of listListeners) listener(read, rows)
    if (rereadWines || friendIdsOf(next).some((id) => !next.winesReadFor.has(id))) void readWines(read.userId)
    return true
  }

  return {
    current: () => circle,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Each friend list that counted, as the server sent it, so an open Social screen keeps up (#755). */
    onList(listener: (read: FriendsRead, rows: readonly Friendship[]) => void) {
      listListeners.add(listener)
      return () => {
        listListeners.delete(listener)
      }
    },
    /** Whoever is signed in now, or null. */
    open(userId: string | null) {
      if (userId !== circle.userId) set(openCircle(userId, clock))
    },
    startRead,
    takeList,
    drop: (userId: string, friendId: string) => set(withoutFriend(circle, userId, friendId, ++clock)),
    /** Back in the app: what changed on other phones meanwhile. */
    async catchUp(userId: string) {
      const read = startRead(userId)
      try {
        takeList(read, await fetchFriendships(userId), true)
      } catch (e) {
        console.warn('Could not refresh friends', e)
      }
    },
  }
}
