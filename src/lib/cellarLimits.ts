import { FREE_WINE_LIMIT } from '../config'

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

/**
 * Wines that fit in a free account. Keeps every wishlist bottle and the
 * earliest tasted wines, up to the cap. Pro accounts keep the whole list.
 */
export function winesWithinFreeCellar<T extends CellarSlot>(
  wines: T[],
  isPro: boolean,
  limit = FREE_WINE_LIMIT,
): T[] {
  if (isPro) return wines
  const triedIndexes: number[] = []
  wines.forEach((wine, index) => {
    if (wine.status !== 'wishlist') triedIndexes.push(index)
  })
  const keptTried = new Set(
    triedIndexes
      .sort((a, b) => (wines[a].addedAt ?? 0) - (wines[b].addedAt ?? 0) || a - b)
      .slice(0, limit),
  )
  return wines.filter((wine, index) => wine.status === 'wishlist' || keptTried.has(index))
}
