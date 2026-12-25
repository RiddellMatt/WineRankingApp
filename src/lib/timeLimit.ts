/** How long a save may wait for the server before it is left to the phone's queue (#525). */
export const SAVE_WAIT_MS = 12_000
/**
 * How long the screen waits for the launch's store check (#564). It only stops the
 * waiting: the check goes on, and passing this is no answer about anybody's Pro.
 */
export const STORE_WAIT_MS = 5_000

/**
 * Runs `send`, and gives it up after `ms`: the signal cancels its requests, and
 * it fails as a dropped connection does, whether or not they heed the signal.
 */
export async function withTimeLimit<T>(ms: number, send: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort()
      reject(new TypeError('Failed to fetch'))
    }, ms)
  })
  try {
    return await Promise.race([send(abort.signal), late])
  } finally {
    clearTimeout(timer)
  }
}

/** Between two steps of a send: one that was given up takes no further step. */
export function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new TypeError('Failed to fetch')
}
