import { useCallback, useEffect, useState } from 'react'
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

/** Loads the cellar for whoever is signed in, and keeps the copy of it on the phone. */
export function useAccountCellar(options: AccountCellarOptions) {
  const { userId, deviceOnly } = options
  const [wines, setWines] = useState<Wine[]>(() => (deviceOnly ? loadWines() : []))
  const [cellarLoading, setCellarLoading] = useState(false)
  const [cellarLoadFailed, setCellarLoadFailed] = useState<'offline' | 'error' | null>(null)
  const [cellarReady, setCellarReady] = useState(false)
  const [retry, setRetry] = useState(0)
  const retryCellar = useCallback(() => setRetry((n) => n + 1), [])

  useEffect(() => {
    const { discardIfReset, fetchWines, onSignedOut, onDiscarded, onLoaded } = options
    if (!userId) {
      if (deviceOnly) setWines(loadWines())
      onSignedOut()
      setCellarLoadFailed(null)
      setCellarReady(true)
      return
    }
    setCellarReady(false)
    setCellarLoadFailed(null)
    let cancelled = false
    setCellarLoading(true)
    ;(async () => {
      let discarded = false
      try {
        discarded = await discardIfReset(userId)
        if (discarded) onDiscarded(userId)
        const cloud = await fetchWines(userId)
        if (!cancelled) {
          setWines(applyOutbox(cloud, loadOutbox(userId)))
          onLoaded(userId, cloud, discarded)
        }
      } catch (e) {
        if (!cancelled) {
          console.warn("Couldn't load the cellar from the account", e)
          setCellarLoadFailed(isNetworkError(e) ? 'offline' : 'error')
          setWines(discarded ? [] : applyOutbox(loadCellarCache(userId) ?? [], loadOutbox(userId)))
        }
      } finally {
        if (!cancelled) {
          setCellarLoading(false)
          setCellarReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, deviceOnly, retry])

  useEffect(() => {
    if (userId) setCellarReady(false)
  }, [userId, deviceOnly])

  // Keep a copy of the signed-in cellar on the phone, so it opens without signal.
  useEffect(() => {
    if (!userId || !cellarReady || cellarLoading) return
    saveCellarCache(userId, wines)
  }, [wines, userId, cellarReady, cellarLoading])

  return { wines, setWines, cellarReady: cellarReady && !cellarLoading, cellarLoading, cellarLoadFailed, retryCellar }
}
