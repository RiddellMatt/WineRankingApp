import { useEffect, useRef } from 'react'
import { IconChevron } from './icons/UiIcons'

interface Props {
  /** The screen this goes back to, as iOS names it: "More", "Friends". */
  label: string
  onClick: () => void
}

/** A swipe that starts this close to the left edge can go back, as in iOS. */
const EDGE_PX = 24
const MIN_DISTANCE_PX = 70
const MAX_DRIFT_PX = 45

/** Back buttons on screen, newest last. Only the newest, the innermost page, takes the swipe. */
const swipeStack: symbol[] = []

/** iOS-style back control: a left chevron and the previous screen's name, 44pt tall. */
export function BackButton({ label, onClick }: Props) {
  const onBack = useRef(onClick)
  onBack.current = onClick

  // Swipe right from the left edge goes back, while this button is on screen.
  useEffect(() => {
    const id = Symbol('back')
    swipeStack.push(id)
    let start: { x: number; y: number } | null = null
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      start = event.touches.length === 1 && touch && touch.clientX <= EDGE_PX ? { x: touch.clientX, y: touch.clientY } : null
    }
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      if (!start || !touch) return
      const dx = touch.clientX - start.x
      const dy = Math.abs(touch.clientY - start.y)
      start = null
      const innermost = swipeStack[swipeStack.length - 1] === id
      if (innermost && dx >= MIN_DISTANCE_PX && dy <= MAX_DRIFT_PX && !document.querySelector('[aria-modal="true"]')) {
        onBack.current()
      }
    }
    const onCancel = () => {
      start = null
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchend', onEnd, { passive: true })
    window.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      swipeStack.splice(swipeStack.indexOf(id), 1)
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onCancel)
    }
  }, [])

  return (
    <button type="button" className="nav-back" onClick={onClick}>
      <IconChevron className="ui-icon nav-back-chevron" size={22} />
      <span>{label}</span>
    </button>
  )
}
