import { STORAGE_PREFIX } from '../brand'

/**
 * The address typed for each friend request sent from this phone, so its
 * "Pending sent" row can tell two people with the same name apart (#593). The
 * server never gives an address out, so it stays here: one account's at a time,
 * and gone on sign-out. Another phone shows the name alone.
 */
const KEY = `${STORAGE_PREFIX}.friend-request-addresses.v1`

interface Saved {
  userId: string
  /** By friendship id. */
  addresses: Record<string, string>
}

/** What this account typed, by friendship id. Another account's are forgotten. */
export function friendRequestAddresses(userId: string): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (saved?.userId === userId && saved.addresses && typeof saved.addresses === 'object') return saved.addresses
  } catch {
    // Unreadable, or storage is blocked.
  }
  forgetFriendRequestAddresses()
  return {}
}

/** Keeps the address of a request just sent, and drops those of requests no longer in `pendingIds`. */
export function rememberFriendRequestAddress(userId: string, friendshipId: string, address: string, pendingIds: string[]): void {
  const pending = Object.entries(friendRequestAddresses(userId)).filter(([id]) => pendingIds.includes(id))
  const saved: Saved = { userId, addresses: { ...Object.fromEntries(pending), [friendshipId]: address.trim() } }
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Private mode or a full store: the row shows the name alone.
  }
}

/** Drops the addresses of requests that no longer wait: cancelled or answered. */
export function forgetFriendRequestAddress(userId: string, friendshipIds: string[]): void {
  const addresses = friendRequestAddresses(userId)
  const kept = Object.entries(addresses).filter(([id]) => !friendshipIds.includes(id))
  if (kept.length === Object.keys(addresses).length) return
  if (kept.length === 0) {
    forgetFriendRequestAddresses()
    return
  }
  const saved: Saved = { userId, addresses: Object.fromEntries(kept) }
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Private mode or a full store: the next request sent drops them.
  }
}

/** Once the account is deleted. Another account's stay. */
export function forgetFriendRequestAddressesOf(userId: string): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (saved?.userId === userId) forgetFriendRequestAddresses()
  } catch {
    // Unreadable: the next look at them drops them.
  }
}

export function forgetFriendRequestAddresses(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Private mode or a blocked storage API.
  }
}
