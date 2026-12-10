import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'

/**
 * A guest who signs in to an existing account (instead of saving the guest
 * one) would leave their wines behind on the guest user. Before that sign-in
 * we keep a copy on the device; once the other account loads, the app offers
 * to upload it there.
 */
const KEY = `${STORAGE_PREFIX}.guest-carry-over.v1`

interface CarryOver {
  fromUserId: string
  wines: Wine[]
}

export function saveGuestCarryOver(fromUserId: string, wines: Wine[]): void {
  try {
    if (wines.length === 0) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify({ fromUserId, wines } satisfies CarryOver))
  } catch {
    // Storage blocked: the wines stay on the guest account.
  }
}

export function clearGuestCarryOver(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Ignore storage failures.
  }
}

/**
 * The guest's wines for another account, with new ids so they never collide
 * with the rows still owned by the guest user. Null when there is nothing to
 * bring, or when this is the guest account itself (a sign-in that failed).
 */
export function takeGuestCarryOver(
  forUserId: string,
  newId: () => string = () => crypto.randomUUID(),
): Wine[] | null {
  let parsed: CarryOver | null = null
  try {
    const raw = localStorage.getItem(KEY)
    parsed = raw ? (JSON.parse(raw) as CarryOver) : null
  } catch {
    parsed = null
  }
  if (!parsed || !Array.isArray(parsed.wines) || parsed.wines.length === 0) return null
  if (parsed.fromUserId === forUserId) return null
  clearGuestCarryOver()
  // Friends tagged by the guest can't exist (guests can't add friends), so drop the tags.
  return parsed.wines.map((wine) => ({ ...wine, id: newId(), withFriendIds: [] }))
}
