/**
 * Push and back motion for pages inside a tab (DESIGN.md, Navigation): a
 * pushed page slides in from the right; Back slides it out to the right and
 * the page underneath comes back from a little to the left. Played on the
 * scrolling content area with the Web Animations API, so no screen needs a
 * wrapper. Timings match `--dur-base` and `--ease-out` in index.css.
 */
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const PUSH_MS = 250
const POP_OUT_MS = 180
const POP_IN_MS = 220

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function canAnimate(el: HTMLElement | null): el is HTMLElement {
  return Boolean(el && typeof el.animate === 'function' && !reducedMotion())
}

/** The new page arrives from the right edge. */
export function playPushIn(el: HTMLElement | null): void {
  if (!canAnimate(el)) return
  el.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], {
    duration: PUSH_MS,
    easing: EASE_OUT,
  })
}

/**
 * The current page leaves to the right. Resolves once it's off screen, with
 * the animation still holding it there: pass it to `playPopIn` after the
 * page underneath has rendered, so the old page never flashes back.
 */
export function playPopOut(el: HTMLElement | null): Promise<Animation | null> {
  if (!canAnimate(el)) return Promise.resolve(null)
  const animation = el.animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }],
    { duration: POP_OUT_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
  )
  return animation.finished.then(
    () => animation,
    () => null,
  )
}

/** The page underneath settles back from a little to the left. */
export function playPopIn(el: HTMLElement | null, popOut: Animation | null = null): void {
  popOut?.cancel()
  if (!canAnimate(el)) return
  el.animate(
    [
      { transform: 'translateX(-25%)', opacity: 0.6 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
    { duration: POP_IN_MS, easing: EASE_OUT },
  )
}
