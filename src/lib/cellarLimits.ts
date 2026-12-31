import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../config'

/** Raised by the database when a free account inserts a tasted wine past the cap. */
export const FREE_CELLAR_FULL_MESSAGE = 'Free cellar is full.'

/** Free accounts can add a tasted wine while they are still under the cap. */
export function canAddTriedWine(
  count: number,
  isPro: boolean,
  limit = FREE_WINE_LIMIT,
): boolean {
  return isPro || count < limit
}

export function isFreeCellarFullError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error ?? '')
  return message.includes(FREE_CELLAR_FULL_MESSAGE)
}

type CellarSlot = { status?: string; addedAt?: number }
export type FreeRoom = { tried: number; wishlist: number }

/** How many more wines of each kind a free account with this cellar can take. */
export function freeRoom(cellar: readonly CellarSlot[]): FreeRoom {
  const wishlist = cellar.filter((wine) => wine.status === 'wishlist').length
  return {
    tried: Math.max(0, FREE_WINE_LIMIT - (cellar.length - wishlist)),
    wishlist: Math.max(0, FREE_WISHLIST_LIMIT - wishlist),
  }
}

/** The wines that fit in that room, oldest first, in the order they came. */
export function winesWithinFreeCellar<T extends CellarSlot>(wines: readonly T[], room: FreeRoom): T[] {
  const oldestFirst = [...wines].sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0))
  const kept = new Set([
    ...oldestFirst.filter((wine) => wine.status !== 'wishlist').slice(0, room.tried),
    ...oldestFirst.filter((wine) => wine.status === 'wishlist').slice(0, room.wishlist),
  ])
  return wines.filter((wine) => kept.has(wine))
}
