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
  /** Whether something besides the queue waits for the next try: wines held for Pro (#877). */
  alsoWaiting?: () => boolean
}) {
  const { userId, canSend } = options
  const resend = useRef(options.resend)
  resend.current = options.resend
  const alsoWaiting = useRef(options.alsoWaiting)
  alsoWaiting.current = options.alsoWaiting
  const [retries] = useState(() => createRetries(() => resend.current()))
  const [unsent, setUnsent] = useState<Unsent>(NONE)
  const held = useRef(NONE)
  /** Those a full free cellar refused while the screen says Pro. Some may not count as unsent yet. */
  const [forPro, setForPro] = useState<Unsent>(NONE)
  const forProRef = useRef(NONE)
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
      forProRef.current = NONE
      setForPro(NONE)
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
    const waiting = forProRef.current.ids.filter((id) => queued.has(id))
    if (waiting.length !== forProRef.current.ids.length) {
      forProRef.current = { ...forProRef.current, ids: waiting }
      setForPro(forProRef.current)
    }
    return ids.length
  }, [])

  const waiting = new Set(forPro.owner === userId ? forPro.ids : [])
  return {
    count: unsent.owner === userId ? unsent.ids.length : 0,
    /** How many of those wait for Pro to be linked. */
    forPro: unsent.owner === userId ? unsent.ids.filter((id) => waiting.has(id)).length : 0,
    isForPro: useCallback((wineId: string) => forProRef.current.ids.includes(wineId), []),
    /** These queued changes wait for the open account's Pro to be linked (#586). */
    waitForPro: useCallback((owner: string, wineIds: string[]) => {
      const before = forProRef.current.owner === owner ? forProRef.current.ids : []
      const ids = [...new Set([...before, ...wineIds])]
      if (ids.length === before.length) return
      forProRef.current = { owner, ids }
      setForPro(forProRef.current)
    }, []),
    sendStarted: retries.started,
    /** What `alsoWaiting` is about didn't get in: tried again with the queue. */
    othersWait: retries.wait,
    /**
     * The send of the queue is over. Without a connection it wasn't a try: the
     * reconnect is. Nor was it for a change still waiting for an older one to
     * the same wine (`waitsItsTurn`), which is sent as soon as that is over.
     */
    sendEnded: useCallback(
      (owner: string, tried: boolean, waitsItsTurn: (wineId: string) => boolean = () => false) => {
        const failed = tried ? loadOutbox(owner).map(outboxEntryId).filter((id) => !waitsItsTurn(id)) : []
        retries.ended(note(owner, failed) > 0 || Boolean(alsoWaiting.current?.()))
      },
      [note, retries],
    ),
    /** Part way through a send one got no answer: what is left is said now, not when the rest has had its turn (#663). */
    unansweredSoFar: useCallback((owner: string, left: string[]) => {
      held.current = { owner, ids: left }
      setUnsent(held.current)
    }, []),
    /** Saves or a removal sent directly failed, and are queued now. */
    directSendFailed: useCallback(
      (owner: string, wineIds: string[]) => {
        if (note(owner, wineIds) > 0) retries.failed()
      },
      [note, retries],
    ),
  }
}
