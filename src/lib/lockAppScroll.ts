const LOCK_CLASS = 'app-scroll-locked'
/** Open sheets holding the lock: one closing over another leaves it on. */
let holders = 0

/** Prevent the native `.content` scroller from moving while a modal is open. */
export function lockAppScroll(): () => void {
  holders++
  document.documentElement.classList.add(LOCK_CLASS)
  let released = false
  return () => {
    if (released) return
    released = true
    if (--holders === 0) document.documentElement.classList.remove(LOCK_CLASS)
  }
}
