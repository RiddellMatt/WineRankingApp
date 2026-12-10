import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** How long a sheet takes to slide away; matches `--dur-base` in index.css. */
const EXIT_MS = 250
/** A drag past this share of the sheet's height closes it. */
const CLOSE_FRACTION = 0.25
/** A downward flick faster than this (px per ms) closes it whatever the distance. */
const FLICK_SPEED = 0.6

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

interface Options {
  onClose: () => void
  /** Asked before a drag or close goes through, e.g. to confirm losing unsaved input. */
  canClose?: () => boolean | Promise<boolean>
  /** While true (saving, paying), the sheet stays put. */
  locked?: boolean
}

/**
 * Bottom-sheet exit and drag to dismiss (DESIGN.md, Navigation): the sheet
 * slides back down instead of vanishing, and dragging its grabber or header
 * down past a quarter of its height, or flicking it, closes it.
 */
export function useSheetDismiss<T extends HTMLElement = HTMLDivElement>({ onClose, canClose, locked = false }: Options) {
  const sheetRef = useRef<T>(null)
  // 'slide': play the CSS exit; 'drag': the sheet is already moving from the finger.
  const [closing, setClosing] = useState<false | 'slide' | 'drag'>(false)
  const closingRef = useRef(false)
  const timer = useRef<number | null>(null)
  const drag = useRef<{ id: number; startY: number; lastY: number; lastT: number; speed: number } | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const canCloseRef = useRef(canClose)
  canCloseRef.current = canClose

  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current)
  }, [])

  const finish = useCallback(() => {
    if (reducedMotion()) {
      onCloseRef.current()
      return
    }
    closingRef.current = true
    setClosing('slide')
    timer.current = window.setTimeout(() => onCloseRef.current(), EXIT_MS)
  }, [])

  /** Close with the slide-down exit. Pass `force` to skip `canClose`. */
  const close = useCallback(
    async (force = false) => {
      if (closingRef.current) return
      if (!force && canCloseRef.current && !(await canCloseRef.current())) return
      finish()
    },
    [finish],
  )

  function setOffset(y: number, animate: boolean) {
    const el = sheetRef.current
    if (!el) return
    el.style.transition = animate ? 'transform var(--dur-base) var(--ease-spring)' : 'none'
    el.style.transform = y > 0 ? `translateY(${y}px)` : ''
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (locked || closingRef.current || event.button > 0) return
    // Buttons in the header (Close) keep their own tap.
    if ((event.target as HTMLElement).closest('button, a, input, textarea, select')) return
    drag.current = { id: event.pointerId, startY: event.clientY, lastY: event.clientY, lastT: event.timeStamp, speed: 0 }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    const dt = Math.max(1, event.timeStamp - d.lastT)
    d.speed = (event.clientY - d.lastY) / dt
    d.lastY = event.clientY
    d.lastT = event.timeStamp
    setOffset(Math.max(0, event.clientY - d.startY), false)
  }

  async function onPointerEnd(event: ReactPointerEvent<HTMLElement>) {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    drag.current = null
    const dy = Math.max(0, event.clientY - d.startY)
    const height = sheetRef.current?.offsetHeight ?? 1
    const wantsClose = dy > height * CLOSE_FRACTION || (dy > 12 && d.speed > FLICK_SPEED)
    if (!wantsClose) {
      setOffset(0, true)
      return
    }
    if (canCloseRef.current) {
      // Settle back while asking, then slide away only if they agree.
      setOffset(0, true)
      if (await canCloseRef.current()) finish()
      return
    }
    // Carry on from where the finger let go, rather than jumping back first.
    const el = sheetRef.current
    if (el && !reducedMotion()) {
      el.style.transition = `transform ${EXIT_MS}ms var(--ease-out)`
      el.style.transform = 'translateY(100%)'
    }
    closingRef.current = true
    setClosing('drag')
    timer.current = window.setTimeout(() => onCloseRef.current(), reducedMotion() ? 0 : EXIT_MS)
  }

  return {
    sheetRef,
    closing,
    /** Add to the backdrop: `is-closing` fades it, `is-sliding-out` also slides the sheet. */
    closingClass: closing === 'slide' ? ' is-closing is-sliding-out' : closing ? ' is-closing' : '',
    close,
    /** Spread on the grabber and the sheet header. */
    dragHandleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      'data-sheet-handle': '',
    },
  }
}

/** How long a centred dialog takes to fade out; matches `--dur-fast`. */
const DIALOG_EXIT_MS = 150

/**
 * Exit for centred dialogs (DESIGN.md, Motion): they fade and sink a little
 * instead of vanishing. Add `closingClass` to the backdrop and call `close`
 * wherever the dialog is dismissed.
 */
export function useDialogExit(onClose: () => void) {
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const timer = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current)
  }, [])

  const close = useCallback(() => {
    if (closingRef.current) return
    if (reducedMotion()) {
      onCloseRef.current()
      return
    }
    closingRef.current = true
    setClosing(true)
    timer.current = window.setTimeout(() => onCloseRef.current(), DIALOG_EXIT_MS)
  }, [])

  return { close, closingClass: closing ? ' is-fading-out' : '' }
}
