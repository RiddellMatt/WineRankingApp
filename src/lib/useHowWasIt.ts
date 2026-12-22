import { useEffect, useState } from 'react'
import type { Wine } from '../types'
import { HOW_WAS_IT_EVENT, cancelHowWasItExcept, listenForHowWasIt, takePendingHowWasIt } from './howWasIt'

/**
 * "How was it?" reminders against the cellar on screen: drops ones for wines
 * already logged or deleted, and opens the wine a tapped reminder is about.
 * Both wait for `ready`, so an unloaded cellar never looks like an empty one.
 */
export function useHowWasIt(options: {
  userId: string | null
  ready: boolean
  wines: Wine[]
  onOpen: (wine: Wine) => void
}): void {
  const { userId, ready, wines, onOpen } = options

  useEffect(() => {
    if (!userId || !ready) return
    void cancelHowWasItExcept(new Set(wines.filter((w) => w.status === 'wishlist').map((w) => w.id)))
  }, [wines, userId, ready])

  useEffect(() => {
    void listenForHowWasIt()
  }, [])

  const [tappedId, setTappedId] = useState<string | null>(null)
  useEffect(() => {
    const onTap = (event: Event) => setTappedId(String((event as CustomEvent).detail))
    window.addEventListener(HOW_WAS_IT_EVENT, onTap)
    const pending = takePendingHowWasIt()
    if (pending) setTappedId(pending)
    return () => window.removeEventListener(HOW_WAS_IT_EVENT, onTap)
  }, [])
  useEffect(() => {
    if (!tappedId || !ready) return
    const wine = wines.find((w) => w.id === tappedId)
    setTappedId(null)
    if (wine?.status === 'wishlist') onOpen(wine)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once the cellar can show the wine
  }, [tappedId, ready, wines])
}
