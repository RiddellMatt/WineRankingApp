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

/**
 * Counts each time someone starts to leave a pushed page: Back, or a swipe
 * from the edge, before the page has gone. Work that must not carry on over
 * another screen compares two readings.
 */
let leaves = 0

export function noteLeaving(): void {
  leaves += 1
}

export function leaveCount(): number {
  return leaves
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
  const dragged = takeDragOut()
  if (dragged) return Promise.resolve(dragged)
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

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> }
}

/**
 * Push or pop with the View Transitions API where the WebView has it (iOS 18
 * and later): the browser keeps a picture of the old page, so it can shift a
 * little to the left under the new one, as in iOS, instead of vanishing. The
 * nav-bar title cross-fades at the same time. `update` must apply the change
 * synchronously (wrap React state in `flushSync`). Returns false when the API
 * is missing or motion is reduced; the caller then uses `playPushIn` and
 * `playPopOut`.
 */
export function startPageTransition(kind: 'push' | 'pop', update: () => void): boolean {
  const doc = typeof document === 'undefined' ? null : (document as ViewTransitionDocument)
  if (!doc?.startViewTransition || reducedMotion()) return false
  // A swipe-back already moved the page off screen: finish with the plain pop.
  if (kind === 'pop' && dragOut) return false
  const root = doc.documentElement
  root.classList.add(`vt-${kind}`)
  try {
    const transition = doc.startViewTransition(update)
    transition.finished.finally(() => root.classList.remove(`vt-${kind}`))
  } catch {
    root.classList.remove(`vt-${kind}`)
    return false
  }
  return true
}

/** Fallback title change: the new title fades in, from the side it came from. */
export function playTitleIn(el: HTMLElement | null, kind: 'push' | 'pop'): void {
  if (!canAnimate(el)) return
  const from = kind === 'push' ? '12px' : '-12px'
  el.animate(
    [
      { transform: `translateX(${from})`, opacity: 0 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
    { duration: 150, easing: EASE_OUT },
  )
}

/**
 * Swipe-back that follows the finger (BackButton): while the finger drags
 * from the left edge, the page moves with it. If the swipe goes back, the
 * page finishes sliding out and the animation is kept here for `playPopOut`,
 * so Back doesn't replay it from the start. Otherwise the page springs back.
 */
let dragOut: Animation | null = null

function takeDragOut(): Animation | null {
  const animation = dragOut
  dragOut = null
  return animation
}

export interface PageDrag {
  move(dx: number): void
  /** Finish the swipe; resolves true once the page is off screen and Back should run. */
  release(commit: boolean, velocity: number): Promise<boolean>
}

export function startPageDrag(el: HTMLElement | null): PageDrag | null {
  if (!canAnimate(el)) return null
  const width = el.getBoundingClientRect().width || window.innerWidth
  let x = 0
  el.style.willChange = 'transform'
  el.style.boxShadow = '-8px 0 24px rgba(0, 0, 0, 0.25)'
  const clear = () => {
    el.style.transform = ''
    el.style.willChange = ''
    el.style.boxShadow = ''
  }
  return {
    move(dx) {
      x = Math.max(0, Math.min(width, dx))
      el.style.transform = `translateX(${x}px)`
    },
    async release(commit, velocity) {
      const remaining = commit ? width - x : x
      // Faster flicks finish faster, within the everyday motion range.
      const speed = Math.max(Math.abs(velocity), 0.8)
      const duration = Math.round(Math.min(280, Math.max(120, remaining / speed)))
      const animation = el.animate(
        [{ transform: `translateX(${x}px)` }, { transform: `translateX(${commit ? width : 0}px)` }],
        { duration, easing: EASE_OUT, fill: 'forwards' },
      )
      el.style.transform = ''
      try {
        await animation.finished
      } catch {
        // Cancelled: treat as sprung back.
      }
      el.style.willChange = ''
      el.style.boxShadow = ''
      if (!commit) {
        animation.cancel()
        clear()
        return false
      }
      dragOut = animation
      // If Back didn't pick the page up (it never called playPopOut), bring it back.
      window.setTimeout(() => {
        if (dragOut === animation) {
          dragOut = null
          animation.cancel()
        }
      }, 800)
      return true
    },
  }
}

/** Counts the growths, so one cut short by the next doesn't end that one's motion. */
let growths = 0

/**
 * Open something from the element that was tapped, with View Transitions
 * (iOS 18+): the element and the opened view share `name`, so the browser
 * grows one into the other (a wine card into its detail sheet). `update` must
 * apply the change synchronously. Returns false when the API is missing or
 * motion is reduced, and the caller opens as usual.
 */
export function startGrowTransition(from: HTMLElement | null, name: string, update: () => void): boolean {
  const doc = typeof document === 'undefined' ? null : (document as ViewTransitionDocument)
  if (!from || !doc?.startViewTransition || reducedMotion()) return false
  const root = doc.documentElement
  const growth = ++growths
  root.classList.add('vt-grow')
  from.style.setProperty('view-transition-name', name)
  try {
    const transition = doc.startViewTransition(() => {
      from.style.removeProperty('view-transition-name')
      update()
    })
    transition.finished.finally(() => {
      if (growth === growths) root.classList.remove('vt-grow')
    })
  } catch {
    from.style.removeProperty('view-transition-name')
    root.classList.remove('vt-grow')
    return false
  }
  return true
}
