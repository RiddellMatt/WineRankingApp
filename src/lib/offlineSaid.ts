import { useEffect, useSyncExternalStore } from 'react'

/**
 * Whether a message in the page already says there is no connection. The
 * offline pill gives way to it: one message at a time (#452).
 */
let messages = 0
const listeners = new Set<() => void>()

function change(by: number): void {
  messages += by
  for (const listener of listeners) listener()
}

/** For a message in the page that says it, while `active`. */
export function useSaysOffline(active = true): void {
  useEffect(() => {
    if (!active) return
    change(1)
    return () => change(-1)
  }, [active])
}

export function useOfflineSaid(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => messages > 0,
    () => false,
  )
}
