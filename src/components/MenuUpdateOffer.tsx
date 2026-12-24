import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { dropOfferRoom, makeRoomForOffer } from '../lib/floatingOffer'

/** A tap this soon was meant for the card under the offer, and goes to it. */
const PASS_THROUGH_MS = 300
/** For this long after that a tap could have been meant for either: it does nothing. */
const UNSURE_MS = 400
/** After it has faded, the offer still catches a tap that was on its way to it. */
const LEAVE_MS = 400

interface Props {
  open: boolean
  onUpdate: () => void
}

/**
 * Offers to update scan results once the cellar has loaded (#569). It floats
 * above the tab bar, so it never moves the page. Keep it mounted while results
 * show: it follows the finger, so a press that began before it appeared is
 * never taken for a tap on it.
 */
export function MenuUpdateOffer({ open, onUpdate }: Props) {
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  /** Takes taps, rather than letting them through to the card. */
  const [solid, setSolid] = useState(false)
  const sureAt = useRef(0)
  const pressed = useRef(new Set<number>())
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const down = (event: PointerEvent) => {
      // A first finger means every earlier one has gone, even if its end was missed.
      if (event.isPrimary) pressed.current.clear()
      pressed.current.add(event.pointerId)
    }
    const up = (event: PointerEvent) => pressed.current.delete(event.pointerId)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    let timer: number
    const wait = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (pressed.current.size > 0) return
        stop()
        sureAt.current = performance.now() + UNSURE_MS
        setSolid(true)
      }, PASS_THROUGH_MS)
    }
    // The click of a press comes after the finger lifts, so a press starts the wait again.
    const events = ['pointerdown', 'pointerup', 'pointercancel']
    const stop = () => events.forEach((name) => window.removeEventListener(name, wait, true))
    events.forEach((name) => window.addEventListener(name, wait, true))
    wait()
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [open])

  useEffect(() => {
    if (open || !shown) return
    const timer = window.setTimeout(() => {
      setShown(false)
      setSolid(false)
    }, LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [open, shown])

  useLayoutEffect(() => {
    if (open && ref.current) return makeRoomForOffer(ref.current)
  }, [open])
  useEffect(() => dropOfferRoom, [])

  function handleClick(event: MouseEvent) {
    if (!open) return
    // A keyboard or a screen reader presses it on purpose; its click has no count.
    if (event.detail > 0 && performance.now() < sureAt.current) return
    onUpdate()
  }

  if (!shown) return null
  return (
    <div className={`floating-offer${solid ? ' is-solid' : ''}`} ref={ref} aria-hidden={open ? undefined : true}>
      <div className={`toast${open ? '' : ' is-leaving'}`}>
        <span>Your cellar has loaded. The ranking may change.</span>
        <button type="button" className="toast-dismiss" tabIndex={open ? undefined : -1} onClick={handleClick}>
          Update list
        </button>
      </div>
    </div>
  )
}
