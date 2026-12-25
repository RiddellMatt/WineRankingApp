/**
 * Scrolls `box` just enough that all of `part` is in view. When there isn't room
 * for all of it, its top stays in view.
 *
 * Goes to a position, never by a distance (`scrollBy`): on iOS 26.5 a distance
 * set while the wine form opened took it too far, by as much as if it had been
 * applied twice (#628).
 */
export function showInScrollBox(box: HTMLElement, part: HTMLElement, behavior: ScrollBehavior): void {
  const [shown, wanted] = [box.getBoundingClientRect(), part.getBoundingClientRect()]
  const below = wanted.bottom - shown.bottom
  const above = wanted.top - shown.top
  const distance = below > 0 ? Math.min(below, above) : Math.min(0, above)
  if (distance) box.scrollTo({ top: box.scrollTop + distance, behavior })
}

/** Long enough for a sheet to slide up (0.28s) and its sizes to settle. */
const OPENING_MS = 1000

/**
 * Shows `part` at once, and again if anything moves it while the sheet opens.
 * The first touch, key or wheel ends that: from then on the person decides.
 */
export function showWhileOpening(box: HTMLElement, part: HTMLElement): () => void {
  const show = () => showInScrollBox(box, part, 'auto')
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(show)
  const byPerson = ['pointerdown', 'keydown', 'wheel'] as const
  const stop = () => {
    window.clearTimeout(timer)
    sizes?.disconnect()
    box.removeEventListener('scroll', show)
    for (const type of byPerson) window.removeEventListener(type, stop, true)
  }
  const timer = window.setTimeout(stop, OPENING_MS)
  show()
  for (const el of [box, ...box.children]) sizes?.observe(el)
  box.addEventListener('scroll', show)
  for (const type of byPerson) window.addEventListener(type, stop, { capture: true, passive: true })
  return stop
}
