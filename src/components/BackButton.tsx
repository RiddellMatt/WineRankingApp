import { useEffect, useRef } from 'react'
import { noteLeaving, startPageDrag, type PageDrag } from '../lib/navMotion'
import { IconChevron } from './icons/UiIcons'

interface Props {
  /** The screen this goes back to, as iOS names it: "More", "Friends". */
  label: string
  onClick: () => void
  /**
   * The page to move with the finger during a swipe from the left edge. Without
   * it, the swipe still goes back once it has travelled far enough.
   */
  dragTarget?: () => HTMLElement | null
}

/** A swipe that starts this close to the left edge can go back, as in iOS. */
const EDGE_PX = 24
const MIN_DISTANCE_PX = 70
const MAX_DRIFT_PX = 45
/** A followed swipe goes back past this share of the width, or with a flick. */
const COMMIT_SHARE = 0.35
const FLICK_PX_PER_MS = 0.5

/** Back buttons on screen, newest last. Only the newest, the innermost page, takes the swipe. */
const swipeStack: symbol[] = []

/** iOS-style back control: a left chevron and the previous screen's name, 44pt tall. */
export function BackButton({ label, onClick, dragTarget }: Props) {
  const onBack = useRef(onClick)
  onBack.current = onClick
  const target = useRef(dragTarget)
  target.current = dragTarget

  // Swipe right from the left edge goes back, while this button is on screen.
  useEffect(() => {
    const id = Symbol('back')
    swipeStack.push(id)
    let start: { x: number; y: number } | null = null
    let drag: PageDrag | null = null
    let decided: 'horizontal' | 'vertical' | null = null
    let last = { x: 0, t: 0 }
    let velocity = 0

    const innermost = () => swipeStack[swipeStack.length - 1] === id
    const blocked = () => Boolean(document.querySelector('[aria-modal="true"]'))

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      start =
        event.touches.length === 1 && touch && touch.clientX <= EDGE_PX && innermost() && !blocked()
          ? { x: touch.clientX, y: touch.clientY }
          : null
      decided = null
      velocity = 0
      if (start) last = { x: start.x, t: event.timeStamp }
    }
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!start || !touch) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      if (!decided && Math.hypot(dx, dy) > 10) {
        decided = Math.abs(dx) > Math.abs(dy) && dx > 0 ? 'horizontal' : 'vertical'
        if (decided === 'horizontal') noteLeaving()
        if (decided === 'horizontal' && target.current) drag = startPageDrag(target.current())
      }
      if (decided !== 'horizontal' || !drag) return
      event.preventDefault()
      const dt = event.timeStamp - last.t
      if (dt > 0) velocity = (touch.clientX - last.x) / dt
      last = { x: touch.clientX, t: event.timeStamp }
      drag.move(dx)
    }
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      const from = start
      start = null
      if (!from || !touch) return
      const dx = touch.clientX - from.x
      const dy = Math.abs(touch.clientY - from.y)
      if (drag) {
        const current = drag
        drag = null
        const width = window.innerWidth
        const commit = velocity > FLICK_PX_PER_MS || (dx > width * COMMIT_SHARE && velocity > -FLICK_PX_PER_MS)
        void current.release(commit, velocity).then((back) => {
          if (back) onBack.current()
        })
        return
      }
      if (decided !== 'vertical' && dx >= MIN_DISTANCE_PX && dy <= MAX_DRIFT_PX && innermost() && !blocked()) {
        onBack.current()
      }
    }
    const onCancel = () => {
      start = null
      if (drag) {
        void drag.release(false, 0)
        drag = null
      }
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd, { passive: true })
    window.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      swipeStack.splice(swipeStack.indexOf(id), 1)
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onCancel)
      if (drag) void drag.release(false, 0)
    }
  }, [])

  return (
    <button type="button" className="nav-back" onClick={onClick}>
      <IconChevron className="ui-icon nav-back-chevron" size={22} />
      <span>{label}</span>
    </button>
  )
}
