import { useCallback, useEffect, useState, type SetStateAction } from 'react'
import { loadWines } from '../storage'
import type { Wine } from '../types'
import { applyOutbox, loadCellarCache, loadOutbox, saveCellarCache } from './cellarSync'
import { isNetworkError } from './feedback'

export interface AccountCellarOptions {
  /** The signed-in account, guests included. Null when signed out. */
  userId: string | null
  /** No backend on this build: the cellar is the one kept on this device. */
  deviceOnly: boolean
  /** Drops this phone's copies when the account was reset on the server. True when it was. */
  discardIfReset: (userId: string) => Promise<boolean>
  fetchWines: (userId: string) => Promise<Wine[]>
  onSignedOut: () => void
  onDiscarded: (userId: string) => void
  /** The account answered. `cloud` is its cellar, without queued changes. */
  onLoaded: (userId: string, cloud: Wine[], discarded: boolean) => void
}

interface CellarState {
  /** Whose wines these are. Null: signed out, or the cellar on this device. */
  owner: string | null
  wines: Wine[]
  /** The owner's cellar has come, from the server or from its copy on the phone. */
  arrived: boolean
  loading: boolean
  /** The account's cellar couldn't load; the wines on this phone are shown instead. */
  failed: 'offline' | 'error' | null
  /** The list as it came from the saved copy, which needs no saving until it changes. */
  fromCopy: Wine[] | null
}

const NO_WINES: Wine[] = []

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
  const { userId, deviceOnly } = options
  const [cellar, setCellar] = useState<CellarState>(() => ({
    owner: null,
    wines: deviceOnly ? loadWines() : NO_WINES,
    arrived: false,
    loading: false,
    failed: null,
    fromCopy: null,
  }))
  const [retry, setRetry] = useState(0)
  const retryCellar = useCallback(() => setRetry((n) => n + 1), [])

  const mine = cellar.owner === userId
  const wines = mine ? cellar.wines : NO_WINES
  const cellarLoading = mine ? cellar.loading : userId !== null
  const cellarLoadFailed = mine ? cellar.failed : null
  const cellarReady = mine && cellar.arrived && !cellar.loading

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
    const { discardIfReset, fetchWines, onSignedOut, onDiscarded, onLoaded } = options
    if (!userId) {
      setCellar({
        owner: null,
        wines: deviceOnly ? loadWines() : NO_WINES,
        arrived: deviceOnly,
        loading: false,
        failed: null,
        fromCopy: null,
      })
      onSignedOut()
      return
    }
    // A retry keeps the wines on screen.
    setCellar((current) =>
      current.owner === userId
        ? { ...current, loading: true, failed: null }
        : { owner: userId, wines: NO_WINES, arrived: false, loading: true, failed: null, fromCopy: null },
    )
    let cancelled = false
    ;(async () => {
      let discarded = false
      try {
        discarded = await discardIfReset(userId)
        if (discarded) onDiscarded(userId)
        const cloud = await fetchWines(userId)
        if (cancelled) return
        // Changes made without signal sit on top until the account has them.
        const loaded = applyOutbox(cloud, loadOutbox(userId))
        setCellar({ owner: userId, wines: loaded, arrived: true, loading: false, failed: null, fromCopy: null })
        onLoaded(userId, cloud, discarded)
      } catch (e) {
        if (cancelled) return
        console.warn("Couldn't load the cellar from the account", e)
        const failed = isNetworkError(e) ? 'offline' : 'error'
        // The last copy of this account's cellar on the phone, not the
        // device-only cellar, which is usually empty once signed in.
        const copy = loadCellarCache(userId)
        const outbox = loadOutbox(userId)
        const saved = copy && applyOutbox(copy, outbox)
        setCellar((current) => {
          const settled = { ...current, loading: false, failed } as const
          // A failed retry. After a reset only the copy is safe: the reset
          // cleared it, so whatever it holds was added since.
          if (current.arrived && !discarded) return settled
          if (saved) return { ...settled, wines: saved, arrived: true, fromCopy: saved }
          // Nothing to show but unsent changes. Not "arrived", so this part of
          // a cellar is never saved as if it were the whole one.
          return { ...settled, wines: applyOutbox(discarded ? NO_WINES : current.wines, outbox), arrived: false }
        })
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, deviceOnly, retry])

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
    /** Neither loaded nor given up: show a loading state, not an empty one. */
    cellarPending: userId !== null && !cellarReady && !cellarLoadFailed,
    retryCellar,
  }
}
