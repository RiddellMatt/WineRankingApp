/** Finger travel is scaled down so the row tracks the hand without jumping. */
export const PULL_DAMPING = 0.55
export const PULL_MAX_PX = 84
/** Past this distance, letting go reloads the feed. */
export const PULL_THRESHOLD_PX = 56
/** Height of the status row while a reload is in flight. */
export const PULL_HOLD_PX = 44

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]'
const DIALOG_SELECTOR = '[role="dialog"], dialog'

export function pullOffset(deltaY: number): number {
  if (deltaY <= 0) return 0
  return Math.min(deltaY * PULL_DAMPING, PULL_MAX_PX)
}

export function pullReady(offset: number): boolean {
  return offset >= PULL_THRESHOLD_PX
}

export function shouldArmPull(input: {
  scrollTop: number
  refreshing: boolean
  target: EventTarget | null
}): boolean {
  if (input.refreshing) return false
  if (input.scrollTop > 1) return false
  if (typeof Element !== 'undefined' && input.target instanceof Element) {
    if (input.target.closest(FIELD_SELECTOR)) return false
    if (input.target.closest(DIALOG_SELECTOR)) return false
  }
  return true
}

/**
 * Update an in-progress pull. A downward move at the top of the scroller grows
 * the status row. Scrolling into the list, or a mostly horizontal move, lets
 * the gesture go.
 */
export function pullGestureMove(input: {
  tracking: boolean
  scrollTop: number
  deltaX: number
  deltaY: number
}): { tracking: boolean; offset: number; blockScroll: boolean } {
  if (!input.tracking) return { tracking: false, offset: 0, blockScroll: false }
  if (input.scrollTop > 1) return { tracking: false, offset: 0, blockScroll: false }
  if (Math.abs(input.deltaX) > 18 && Math.abs(input.deltaX) > Math.abs(input.deltaY)) {
    return { tracking: false, offset: 0, blockScroll: false }
  }
  const offset = pullOffset(input.deltaY)
  return { tracking: true, offset, blockScroll: offset > 0 }
}

/**
 * A failed reload keeps the posts already on screen. An empty friend list is a
 * successful result, so the feed clears only after that response arrives.
 */
export function postsAfterRefresh<T>(current: readonly T[], result: { ok: true; posts: readonly T[] } | { ok: false }): T[] {
  if (!result.ok) return [...current]
  return [...result.posts]
}
