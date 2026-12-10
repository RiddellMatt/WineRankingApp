import { STORAGE_PREFIX } from '../brand'

/** Guests see the cellar nudge from this many tried wines. */
export const GUEST_NUDGE_FROM = 3
/** After "Not now", ask again once this many more wines are logged. */
export const GUEST_NUDGE_EVERY = 5

const DISMISSED_KEY = `${STORAGE_PREFIX}.guest-nudge-dismissed-at`

function dismissedAt(): number | null {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

/** Whether the cellar should ask a guest to save. `tick` only forces a re-read after a dismissal. */
export function guestNudgeDue(triedCount: number, _tick = 0, dismissed = dismissedAt()): boolean {
  if (triedCount < GUEST_NUDGE_FROM) return false
  return dismissed === null || triedCount >= dismissed + GUEST_NUDGE_EVERY
}

export function dismissGuestNudge(triedCount: number): void {
  try {
    localStorage.setItem(DISMISSED_KEY, String(triedCount))
  } catch {
    // The card comes back next launch.
  }
}
