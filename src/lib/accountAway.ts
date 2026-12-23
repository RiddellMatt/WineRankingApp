import { showToast } from './feedback'

/**
 * Why the account on this phone can't be reached: its session hasn't been
 * confirmed or renewed. Its saved wines stay open meanwhile (#452). Kept outside
 * React too, for code that acts on a tap. 'connecting': its token ran out and
 * the renewal is only slow so far, so nothing is said yet.
 */
export type Away = 'offline' | 'unreachable' | 'connecting'

let away: Away | null = null

export function setAccountAway(next: Away | null): void {
  away = next
}

export const accountAway = (): Away | null => away

export const NEEDS_CONNECTION = 'Connect to the internet to do this.'

/** The account can't be reached now. */
export function cantReachAccount(): boolean {
  return away !== null || (typeof navigator !== 'undefined' && navigator.onLine === false)
}

/** For anything only the server can do: says so and returns true when it can't be reached. */
export function refuseWithoutConnection(): boolean {
  if (!cantReachAccount()) return false
  showToast(NEEDS_CONNECTION)
  return true
}
