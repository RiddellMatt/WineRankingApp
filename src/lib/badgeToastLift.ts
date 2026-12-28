/** Between a badge toast and a message or the offline pill under it, in px; the gap between those two. */
const STACK_GAP_PX = 8

/** A box's edges, in px from the top of the viewport. */
export interface Edges {
  top: number
  bottom: number
}

/**
 * How far to raise the badge toasts from `rest` so they stand above every box
 * they would meet (#800). A box clear of them, such as a message at the top of
 * the screen, moves nothing. Never past `ceiling`, the end of the status bar.
 */
export function badgeToastLiftPx(rest: Edges, boxes: Edges[], ceiling: number): number {
  let lift = 0
  // From the lowest up: standing above one can meet the next.
  for (const box of [...boxes].sort((a, b) => b.bottom - a.bottom)) {
    const meets = box.bottom + STACK_GAP_PX > rest.top - lift && box.top - STACK_GAP_PX < rest.bottom - lift
    if (meets) lift = Math.ceil(rest.bottom + STACK_GAP_PX - box.top)
  }
  return Math.max(0, Math.min(lift, Math.floor(rest.top - ceiling)))
}

/** Drawn by FeedbackHost: the message toast's region, which is always there, and the offline pill. */
const MESSAGES = '.toast-region'
const PILL = '.offline-banner'

/**
 * Keeps the badge toasts above the message toast and the offline pill while
 * they show, in `--badge-toast-lift` (index.css). It runs before the next
 * paint after any of them comes, goes, moves or changes size. Returns the
 * function that stops it.
 */
export function keepBadgeToastsClear(stack: HTMLElement): () => void {
  const root = document.documentElement
  let applied: number | null = null
  const place = () => {
    const boxes = Array.from(document.querySelectorAll<HTMLElement>(`${MESSAGES}, ${PILL}`), (el) => el.getBoundingClientRect())
      .filter((box) => box.height > 0)
    // From layout, which the lift (a transform) doesn't change.
    const rest = { top: stack.offsetTop, bottom: stack.offsetTop + stack.offsetHeight }
    const lift = badgeToastLiftPx(rest, boxes, parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0)
    if (lift === applied) return
    // Up at once, so nothing is covered on the way; back down it slides.
    stack.classList.toggle('is-settling', applied !== null && lift < applied)
    stack.style.setProperty('--badge-toast-lift', `${lift}px`)
    applied = lift
  }
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
  const watchSizes = () => {
    resized?.disconnect()
    for (const el of [stack, ...document.querySelectorAll(`${MESSAGES}, ${PILL}`)]) resized?.observe(el)
  }
  const changed = new MutationObserver(() => {
    watchSizes()
    place()
  })
  // <html> carries the pill's height and lift, the offer's place and the tab bar's class.
  changed.observe(root, { attributes: true, attributeFilter: ['class', 'style'] })
  const messages = document.querySelector(MESSAGES)
  if (messages) {
    // The message, and its own lift over a sheet's buttons.
    changed.observe(messages, { attributes: true, attributeFilter: ['style'], childList: true })
    // The pill comes and goes beside it.
    if (messages.parentElement) changed.observe(messages.parentElement, { childList: true })
  }
  window.addEventListener('resize', place)
  watchSizes()
  place()
  return () => {
    resized?.disconnect()
    changed.disconnect()
    window.removeEventListener('resize', place)
  }
}
