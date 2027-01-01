import { useCallback, useEffect, useState, useSyncExternalStore, type SetStateAction } from 'react'
import { loadWines } from '../storage'
import type { Wine } from '../types'
import { applyOutbox, loadCellarCache, loadOutbox, outboxEntryId, saveCellarCache } from './cellarSync'
import type { Away } from './accountAway'
import { withoutUndone } from './pourUndo'

export interface AccountCellarOptions {
  /** The signed-in account, guests included. Null when signed out. */
  userId: string | null
  /** The account can't be reached: show the phone's copy and ask for nothing (#452). */
  away: Away | null
  /** No backend on this build: the cellar is the one kept on this device. */
  deviceOnly: boolean
  /** Drops this phone's copies when the account was reset on the server. True when it was. */
  discardIfReset: (userId: string) => Promise<boolean>
  /** Sends changes waiting on this phone, so the cellar that is fetched next has them. True when any of them left the queue. */
  sendQueued: (userId: string) => Promise<boolean>
  /** The whole cellar, or a failure. `onPage` hears of each part that came, with more to follow. */
  fetchWines: (userId: string, onPage: () => void) => Promise<Wine[]>
  onSignedOut: () => void
  onDiscarded: (userId: string) => void
  /** The account answered. `cloud` is its cellar, without queued changes. */
  onLoaded: (userId: string, cloud: Wine[], discarded: boolean) => void
  /** The account didn't answer this time. */
  onFailed: (userId: string) => void
}

/** How long a load may go without an answer before the phone's copy is shown. */
const SHOW_COPY_MS = 3000
/** How long the account may give no answer at all before that is said. A slow connection isn't one that is down (#452). */
const QUIET_MS = 10_000
/** How long queued changes may hold up the cellar. A send that is stuck goes on behind it. */
const SEND_FIRST_MS = 2000
/** How long the rest of the app waits for the cellar when the account is back. */
const CATCH_UP_MS = 10_000

/**
 * Where the wines on screen came from: nowhere yet (at most what was added here
 * since), the phone's copy (or the cellar kept on this device), or the account,
 * once it has answered.
 */
export type CellarSource = 'none' | 'copy' | 'account'

interface CellarState {
  /** Whose wines these are. Null: signed out, or the cellar on this device. */
  owner: string | null
  wines: Wine[]
  /** The owner's cellar has come, from the server or from its copy on the phone. */
  arrived: boolean
  /** The account itself has answered, now or earlier. */
  answered: boolean
  loading: boolean
  /** The account's cellar couldn't load; the wines on this phone are shown instead. */
  failed: boolean
  /** The list as it came from the saved copy, which needs no saving until it changes. */
  fromCopy: Wine[] | null
}

const NO_WINES: Wine[] = []

/** Only the phone's own word counts: a request that fails can't tell a phone without signal from a server that is down (#858). */
const phoneOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
function onConnectionChange(changed: () => void) {
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
  }
}

/**
 * Loads the cellar for whoever is signed in, and keeps the copy of it on the
 * phone.
 *
 * The wines are stored with the account they belong to, and count only while
 * that account is signed in. So on the very render where the account changes,
 * the last one's wines are gone and `cellarReady` is false, before any effect
 * runs. A separate "ready" flag lagged one pass behind, which emptied the saved
 * copy on every launch (#429).
 */
export function useAccountCellar(options: AccountCellarOptions) {
  const { userId, away, deviceOnly } = options
  const [cellar, setCellar] = useState<CellarState>(() => ({
    owner: null,
    wines: deviceOnly ? loadWines() : NO_WINES,
    arrived: false,
    answered: false,
    loading: false,
    failed: false,
    fromCopy: null,
  }))
  const [retry, setRetry] = useState(0)
  /** This account was away, and its cellar hasn't been loaded since. */
  const [behind, setBehind] = useState<string | null>(null)
  const retryCellar = useCallback(() => setRetry((n) => n + 1), [])

  const mine = cellar.owner === userId
  const wines = mine ? cellar.wines : NO_WINES
  const cellarLoading = mine ? cellar.loading : userId !== null
  const offline = useSyncExternalStore(onConnectionChange, phoneOffline)
  /** Why the wines on this phone are shown instead, as the phone has it now, not when the load failed. */
  const cellarLoadFailed = !mine || !cellar.failed ? null : offline ? 'offline' : 'error'
  const cellarReady = mine && cellar.arrived && !cellar.loading

  let cellarSource: CellarSource = 'none'
  if (mine && cellar.answered) cellarSource = 'account'
  else if (mine && cellar.arrived) cellarSource = 'copy'

  /** Changes this account's wines. Does nothing once another account is signed in. */
  const setWines = useCallback(
    (next: SetStateAction<Wine[]>) =>
      setCellar((current) =>
        current.owner === userId
          ? { ...current, wines: typeof next === 'function' ? next(current.wines) : next }
          : current,
      ),
    [userId],
  )

  useEffect(() => {
    const { discardIfReset, sendQueued, fetchWines, onSignedOut, onDiscarded, onLoaded, onFailed } = options
    if (!userId) {
      setCellar({
        owner: null,
        wines: deviceOnly ? loadWines() : NO_WINES,
        arrived: deviceOnly,
        answered: false,
        loading: false,
        failed: false,
        fromCopy: null,
      })
      onSignedOut()
      return
    }
    // Kept, for a change that is sent while this loads: neither the queue nor what was fetched need have it.
    let queued = loadOutbox(userId)
    const withQueue = (wines: Wine[]) => withoutUndone(userId, applyOutbox(applyOutbox(wines, queued), loadOutbox(userId)))
    /** What the phone has: the last copy of this account's cellar, not the device-only cellar, with unsent changes. */
    const showCopy = (failed: boolean, loading: boolean) => {
      const copy = loadCellarCache(userId)
      setCellar((current) => {
        const mine = current.owner === userId
        // Asked again, and only slow: the wines are there already.
        if (mine && current.arrived) return loading ? current : { ...current, loading, failed }
        const saved = copy && withQueue(copy)
        return {
          owner: userId,
          // Without a copy, nothing but unsent changes. Not "arrived", so this
          // part of a cellar is never saved as if it were the whole one.
          wines: saved ?? withQueue(mine ? current.wines : NO_WINES),
          arrived: saved !== null,
          answered: false,
          loading,
          failed,
          fromCopy: saved,
        }
      })
    }
    if (away) {
      setBehind(userId)
      if (away === 'connecting') showCopy(false, true)
      else showCopy(true, false)
      return
    }
    // A retry keeps the wines on screen.
    setCellar((current) =>
      current.owner === userId
        ? { ...current, loading: true, failed: false }
        : { owner: userId, wines: NO_WINES, arrived: false, answered: false, loading: true, failed: false, fromCopy: null },
    )
    let cancelled = false
    const slow = window.setTimeout(showCopy, SHOW_COPY_MS, false, true)
    let quiet = 0
    const answered = () => {
      window.clearTimeout(quiet)
      quiet = window.setTimeout(() => {
        setCellar((current) => (current.owner === userId && current.loading ? { ...current, failed: true } : current))
      }, QUIET_MS)
    }
    answered()
    const caughtUp = window.setTimeout(setBehind, CATCH_UP_MS, null)
    ;(async () => {
      let discarded = false
      try {
        discarded = await discardIfReset(userId)
        if (discarded) {
          queued = []
          onDiscarded(userId)
        }
        if (cancelled) return
        answered()
        const sending = sendQueued(userId).catch((e) => {
          console.warn("Couldn't send the changes waiting on this phone", e)
          return false
        })
        const inTime = await Promise.race([sending.then(() => true), new Promise<false>((resolve) => window.setTimeout(resolve, SEND_FIRST_MS, false))])
        if (cancelled) return
        answered()
        const waiting = loadOutbox(userId)
        const cloud = await fetchWines(userId, () => {
          // A read that "Try again" has replaced says nothing about the new one.
          if (cancelled) return
          answered()
          // It was quiet for too long, but the account is there after all.
          setCellar((current) => (current.owner === userId && current.failed ? { ...current, failed: false } : current))
        })
        if (cancelled) return
        window.clearTimeout(slow)
        window.clearTimeout(quiet)
        // Changes made without signal sit on top until the account has them.
        const loaded = inTime ? withoutUndone(userId, applyOutbox(applyOutbox(cloud, waiting), loadOutbox(userId))) : withQueue(cloud)
        // Read again once a late send is through, for what the account made of it.
        if (!inTime) void sending.then((changed) => changed && !cancelled && retryCellar())
        else {
          // The same for a retry that got through while this was fetched (#524).
          const still = new Set(loadOutbox(userId).map(outboxEntryId))
          if (waiting.some((entry) => !still.has(outboxEntryId(entry)))) retryCellar()
        }
        setCellar({ owner: userId, wines: loaded, arrived: true, answered: true, loading: false, failed: false, fromCopy: null })
        setBehind(null)
        onLoaded(userId, cloud, discarded)
      } catch (e) {
        if (cancelled) return
        console.warn("Couldn't load the cellar from the account", e)
        window.clearTimeout(slow)
        window.clearTimeout(quiet)
        setBehind(null)
        const copy = loadCellarCache(userId)
        const saved = copy && withQueue(copy)
        setCellar((current) => {
          const settled = { ...current, loading: false, failed: true } as const
          // A failed retry. After a reset only the copy is safe: the reset
          // cleared it, so whatever it holds was added since.
          if (current.arrived && !discarded) return settled
          if (saved) return { ...settled, wines: saved, arrived: true, fromCopy: saved }
          // Nothing to show but unsent changes. Not "arrived", so this part of
          // a cellar is never saved as if it were the whole one.
          return { ...settled, wines: withQueue(discarded ? NO_WINES : current.wines), arrived: false }
        })
        onFailed(userId)
      }
    })()
    return () => {
      cancelled = true
      window.clearTimeout(slow)
      window.clearTimeout(quiet)
      window.clearTimeout(caughtUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, away, deviceOnly, retry])

  // Keep a copy of the signed-in cellar on the phone, so it opens without signal.
  useEffect(() => {
    if (!userId || !cellarReady || wines === cellar.fromCopy) return
    saveCellarCache(userId, wines)
  }, [wines, userId, cellarReady, cellar.fromCopy])

  return {
    wines,
    setWines,
    cellarLoading,
    cellarLoadFailed,
    /** This account's cellar is in `wines`. False when a load failed and the phone had no copy. */
    cellarReady,
    /** This account's cellar is on screen, though it may be the phone's copy while the account is asked again. */
    cellarShown: mine && cellar.arrived,
    cellarSource,
    /** Back after being away, with the cellar still to come: everything else waits for it (#452). */
    catchingUp: userId !== null && behind === userId && away === null,
    /** Neither loaded nor given up: show a loading state, not an empty one. */
    cellarPending: userId !== null && !cellarReady && !cellarLoadFailed,
    retryCellar,
  }
}
