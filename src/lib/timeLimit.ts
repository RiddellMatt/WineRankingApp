/**
 * How long the server may leave a change without an answer before it is left to
 * the phone's queue (#525). For a save from the form that is the whole save; for
 * one from the queue it is each request (#580).
 */
export const SAVE_WAIT_MS = 12_000
/** The same for the removal of photos a wine no longer uses, which a save doesn't need: the next one tries again (#580). */
export const TIDY_WAIT_MS = 4_000
/** What any photo gets, however small: the time for a slow answer. */
const PHOTO_WAIT_MS = 30_000
/** The slowest connection a photo of any size gets through on, in bytes per ms: 3 kB a second. */
const SLOWEST_UPLOAD = 3
/**
 * How long one photo sent from the queue may take. `fetch` doesn't say how much
 * of an upload has left the phone, so a slow one looks like a dead one until it
 * is answered, and gets the time its size needs.
 */
export function photoWaitMs(dataUrl: string): number {
  return bytesWaitMs((dataUrl.length * 3) / 4)
}
export function bytesWaitMs(bytes: number): number {
  return PHOTO_WAIT_MS + Math.ceil(bytes / SLOWEST_UPLOAD)
}
/**
 * How long the screen waits for the launch's store check (#564). It only stops the
 * waiting: the check goes on, and passing this is no answer about anybody's Pro.
 */
export const STORE_WAIT_MS = 5_000
/** How long linking a missed purchase again may take before it counts as failed (#603). An answer that comes later still counts. */
export const LINK_WAIT_MS = 12_000

/** Given up without an answer. To everyone else it is a dropped connection. */
export class NoAnswerError extends TypeError {
  constructor() {
    super('Failed to fetch')
  }
}

/** Starts the time over, for the next request of a send that got an answer to its last. */
export type WaitAgain = (ms?: number) => void

/**
 * Runs `send`, and gives it up after `ms`: the signal cancels its requests, and
 * it fails as a dropped connection does, whether or not they heed the signal.
 * A send of several requests can call `waitAgain` before each, so that the limit
 * is on the silence and not on all of them together (#580).
 */
export async function withTimeLimit<T>(ms: number, send: (signal: AbortSignal, waitAgain: WaitAgain) => Promise<T>): Promise<T> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let over = false
  let giveUp = () => {}
  const late = new Promise<never>((_, reject) => {
    giveUp = () => {
      over = true
      abort.abort()
      reject(new NoAnswerError())
    }
  })
  const waitAgain = (next = ms) => {
    if (over) return
    clearTimeout(timer)
    timer = setTimeout(giveUp, next)
  }
  waitAgain()
  try {
    return await Promise.race([send(abort.signal, waitAgain), late])
  } finally {
    over = true
    clearTimeout(timer)
  }
}

/** Between two steps of a send: one that was given up takes no further step. */
export function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new TypeError('Failed to fetch')
}
