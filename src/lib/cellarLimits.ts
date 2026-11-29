import { FREE_WINE_LIMIT } from '../config'

/** Free accounts can add a tasted wine while they are still under the cap. */
export function canAddTriedWine(
  count: number,
  isPro: boolean,
  limit = FREE_WINE_LIMIT,
): boolean {
  return isPro || count < limit
}
