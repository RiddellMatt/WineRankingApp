import { useCallback, useEffect, useRef, useState } from 'react'
import { loadOutbox, outboxEntryId } from './cellarSync'
import { createRetries } from './unsentChanges'

interface Unsent {
  owner: string | null
  /** Wines with a change that is still queued after a failed send. */
  ids: string[]
}

const NONE: Unsent = { owner: null, ids: [] }

/**
 * Counts the open account's changes that failed to send, and has them sent
 * again on a schedule (#524). Both belong to the account that is open: signing
 * out ends them, and only its queue stays on the phone.
 */
export function useUnsentChanges(options: {
  userId: string | null
  /** The account can be used and the phone is online. */
  canSend: boolean
  /** Sends the open account's queue, because the timer asked. */
  resend: () => void
}) {
  const { userId, canSend } = options
  const resend = useRef(options.resend)
  resend.current = options.resend
  const [retries] = useState(() => createRetries(() => resend.current()))
  const [unsent, setUnsent] = useState<Unsent>(NONE)
  const held = useRef(NONE)
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')

  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  useEffect(
    () => () => {
      retries.reset()
      held.current = NONE
      setUnsent(NONE)
    },
    [userId, retries],
  )

  const active = userId !== null && canSend && visible
  useEffect(() => {
    retries.setActive(active)
    return () => retries.setActive(false)
  }, [active, retries])

  /** Adds these to the unsent, and drops what has left the queue. Returns how many there are. */
  const note = useCallback((owner: string, failed: string[]): number => {
    const queued = new Set(loadOutbox(owner).map(outboxEntryId))
    const before = held.current.owner === owner ? held.current.ids : []
    const ids = [...new Set([...before, ...failed])].filter((id) => queued.has(id))
    if (held.current.owner !== owner || ids.join() !== before.join()) {
      held.current = { owner, ids }
      setUnsent(held.current)
    }
    return ids.length
  }, [])

  return {
    count: unsent.owner === userId ? unsent.ids.length : 0,
    sendStarted: retries.started,
    /**
     * The send of the queue is over. Without a connection it wasn't a try: the
     * reconnect is. Nor was it for a change still waiting for an older one to
     * the same wine (`waitsItsTurn`), which is sent as soon as that is over.
     */
    sendEnded: useCallback(
      (owner: string, tried: boolean, waitsItsTurn: (wineId: string) => boolean = () => false) => {
        const failed = tried ? loadOutbox(owner).map(outboxEntryId).filter((id) => !waitsItsTurn(id)) : []
        retries.ended(note(owner, failed) > 0)
      },
      [note, retries],
    ),
    /** Part way through a send one got no answer: what is left is said now, not when the rest has had its turn (#663). */
    unansweredSoFar: useCallback((owner: string, left: string[]) => {
      held.current = { owner, ids: left }
      setUnsent(held.current)
    }, []),
    /** A save or removal sent directly failed, and is queued now. */
    directSendFailed: useCallback(
      (owner: string, wineId: string) => {
        if (note(owner, [wineId]) > 0) retries.failed()
      },
      [note, retries],
    ),
  }
}
