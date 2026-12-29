/**
 * Changes the account hasn't taken yet although a try to send them failed: what
 * is said about them, and when they are tried again (#524). The queue itself is
 * in `cellarSync.ts`.
 */

/** Then every five minutes: each try of a wine with a photo sends the photo again. */
export const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000]

/** `forPro`: all of them wait for Pro to be linked, not for a send that gets through (#586). */
export function unsentMessage(count: number, forPro = false): string {
  if (forPro) {
    return count === 1
      ? "1 change is waiting for Pro to be linked. It's saved on this phone."
      : `${count} changes are waiting for Pro to be linked. They're saved on this phone.`
  }
  return count === 1
    ? "1 change hasn't reached your account yet. It's saved on this phone."
    : `${count} changes haven't reached your account yet. They're saved on this phone.`
}

/** One message at a time: whatever says the account or the connection is gone covers this. */
export function showsUnsent(state: {
  count: number
  signedIn: boolean
  /** Away, or back with the cellar still to come. */
  away: boolean
  phoneOnline: boolean
  /** The cellar is on screen, and nothing says it couldn't load. */
  cellarShown: boolean
  cellarLoadFailed: boolean
}): boolean {
  return state.count > 0 && state.signedIn && !state.away && state.phoneOnline && state.cellarShown && !state.cellarLoadFailed
}

/** When to send again after a send that failed. One timer, and none while a send is running. */
export function createRetries(send: () => void) {
  let step = 0
  let waiting = false
  let sending = false
  let active = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const arm = () => {
    clearTimeout(timer)
    timer = undefined
    if (!active || !waiting || sending) return
    timer = setTimeout(() => {
      timer = undefined
      step = Math.min(step + 1, RETRY_DELAYS_MS.length - 1)
      send()
    }, RETRY_DELAYS_MS[step])
  }

  return {
    /** In front, online and not away. Nothing is tried otherwise. */
    setActive(next: boolean) {
      if (next === active) return
      active = next
      arm()
    },
    /** A send began. Any but the timer's own starts the delays over. */
    started(byTimer: boolean) {
      if (!byTimer) step = 0
      sending = true
      arm()
    },
    ended(unsent: boolean) {
      sending = false
      waiting = unsent
      if (!unsent) step = 0
      arm()
    },
    /** A change that was sent directly, outside the queue, didn't arrive. */
    failed() {
      step = 0
      waiting = true
      arm()
    },
    /** Something else didn't arrive. The delays go on from where they were. */
    wait() {
      waiting = true
      arm()
    },
    /** The account closed: nothing of it is tried again. */
    reset() {
      step = 0
      waiting = false
      sending = false
      arm()
    },
  }
}
