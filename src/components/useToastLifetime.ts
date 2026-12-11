import { useCallback, useEffect, useRef, useState } from 'react'

/** How long the exit animation runs; matches --dur-base. */
const EXIT_MS = 250

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * A toast's life: it stays for `ms`, or until tapped, then plays its exit
 * animation before it's removed, so it leaves the way it came instead of
 * vanishing (DESIGN.md, Motion).
 */
export function useToastLifetime(ms: number, onDone: () => void) {
  const [leaving, setLeaving] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  const dismiss = useCallback(() => setLeaving(true), [])

  useEffect(() => {
    if (leaving) return
    const timer = window.setTimeout(dismiss, ms)
    return () => window.clearTimeout(timer)
  }, [ms, leaving, dismiss])

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => doneRef.current(), prefersReducedMotion() ? 0 : EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])

  return { leaving, dismiss }
}
