/**
 * When a sheet's pinned footer has to give way (#416). A footer stays pinned
 * only while the top of the sheet still fits above it; otherwise the whole
 * sheet scrolls, footer included. Online `pinSheetFooter` decides; offline
 * offlineSheetSpace.ts does, with the banner in the sum.
 */

/** On a sheet whose footer scrolls with the rest, for want of room (index.css). */
export const UNPINNED = 'footer-unpinned'

/** True when `room` px above the footer still shows the `keep` px it must. */
export function footerStaysPinned(room: number, keep: number): boolean {
  // Layout rounds to fractions of a pixel, so a footer that just fits still fits.
  return room + 0.5 >= keep
}

/**
 * How much of the scroll area must show, in px: down to the end of the part
 * marked `data-keep-in-view` (the Pro sheet's title), and, with `rows`, enough
 * for the tallest line or list row to be scrolled into view whole. Null when
 * the sheet marks nothing.
 *
 * Offline asks without rows: the banner leaves so little room that a row would
 * unpin a footer that still shows the prices and the button.
 */
export function keepInViewPx(scroller: HTMLElement, rows = true): number | null {
  const part = scroller.querySelector<HTMLElement>('[data-keep-in-view]')
  if (!part) return null
  const end = part.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop
  if (!rows) return end
  return Math.max(end, ...Array.from(scroller.querySelectorAll('p, li'), (row) => row.getBoundingClientRect().height))
}

/** The last answer for each sheet, and what it was given for. */
const decided = new WeakMap<HTMLElement, { fits: string; unpin: boolean }>()

/**
 * Pins or unpins a sheet's footer while online. Reads heights that are the same
 * either way, so nothing moves unless the answer changes. A sheet pinned again
 * goes back to its top: it can no longer be scrolled by hand.
 *
 * Only the screen, the text size and the footer can change the answer. The rows
 * above also change with the chosen plan (the trial steps), and choosing must
 * not move the cards under the finger.
 */
export function pinSheetFooter(panel: HTMLElement, scroller: HTMLElement): void {
  const style = getComputedStyle(panel)
  const maxHeight = parseFloat(style.maxHeight)
  const keep = keepInViewPx(scroller)
  if (keep == null || !Number.isFinite(maxHeight)) return
  let room = maxHeight - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0)
  for (const part of panel.children) if (part !== scroller) room -= part.getBoundingClientRect().height
  const fits = `${Math.round(room)} ${panel.clientWidth} ${getComputedStyle(document.documentElement).fontSize}`
  const last = decided.get(panel)
  const unpin = last?.fits === fits ? last.unpin : !footerStaysPinned(room, keep)
  decided.set(panel, { fits, unpin })
  if (unpin === panel.classList.contains(UNPINNED)) return
  panel.classList.toggle(UNPINNED, unpin)
  panel.scrollTop = 0
  scroller.scrollTop = 0
}
