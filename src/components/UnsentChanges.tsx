import { useEffect, useState } from 'react'
import { unsentMessage } from '../lib/unsentChanges'
import { LoadError } from './LoadError'

/** Above the cellar: changes the account hasn't taken yet (#524). `UnsentStatus` says it aloud. */
export function UnsentChanges({ count, busy, onRetry }: { count: number; busy: boolean; onRetry: () => void }) {
  return (
    <LoadError
      className="cellar-load-error unsent-changes"
      silent
      message={unsentMessage(count)}
      onRetry={onRetry}
      retryLabel={busy ? 'Trying…' : undefined}
      busy={busy}
    />
  )
}

/** Long enough for a screen reader to pick it up. */
const SAID_MS = 5000

/**
 * Says the line once, when it comes: not on a retry, a new count or a visit to
 * another tab. Always mounted, because a region that arrives with its words in
 * it is often not read, and empty again after, so it isn't found twice.
 */
export function UnsentStatus({ count }: { count: number }) {
  const [said, setSaid] = useState('')
  const shown = count > 0
  useEffect(() => {
    if (!shown) return
    setSaid(unsentMessage(count))
    const timer = window.setTimeout(setSaid, SAID_MS, '')
    return () => {
      window.clearTimeout(timer)
      setSaid('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
  return (
    <p className="visually-hidden" role="status">
      {said}
    </p>
  )
}
