import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { APP_STORE_LISTING_URL, PLAY_STORE_LISTING_URL } from '../brand'
import { track } from '../lib/analytics'
import { stopBannerAds } from '../lib/bannerAds'
import { holdRestOfPage, useUpdateRequired, watchStoreOpening } from '../lib/minVersion'
import { onLaunchComplete } from '../lib/nativeSplash'
import { hideNativeTabBar } from '../lib/nativeTabBar'
import { openInSystemBrowser } from '../lib/openUrl'
import { nativePlatform } from '../lib/platform'
import { THEME_OPTIONS } from '../lib/themes'
import { useAppTheme } from '../lib/useAppTheme'

/** The screen's fade out, matching --dur-fast. */
const EXIT_MS = 150

let reported = false

/** "Time to update", over the whole app, while this build is too old (#454). */
export function UpdateGate() {
  const required = useUpdateRequired()
  const [shown, setShown] = useState(false)
  if (required && !shown) setShown(true)

  useEffect(() => {
    if (required || !shown) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setShown(false), reduced ? 0 : EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [required, shown])

  return shown ? <UpdateScreen leaving={!required} /> : null
}

function UpdateScreen({ leaving }: { leaving: boolean }) {
  const theme = useAppTheme()
  const wordmark = THEME_OPTIONS.find((item) => item.id === theme)?.wordmarkSrc
  const screen = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const stopWatching = useRef<(() => void) | null>(null)
  const [failed, setFailed] = useState(false)

  const ios = nativePlatform() === 'ios'
  const failure = ios
    ? "Couldn't open the App Store. Open it and search for Decanti."
    : "Couldn't open Google Play. Open it and search for Decanti."

  useEffect(() => {
    if (reported) return
    reported = true
    track({ name: 'update_required_shown' })
  }, [])

  useLayoutEffect(() => {
    if (leaving || !screen.current?.parentElement) return
    const before = document.activeElement
    const release = holdRestOfPage(screen.current.parentElement)
    // App.tsx keeps both away and brings them back; this also covers an app that has crashed.
    void hideNativeTabBar()
    void stopBannerAds()
    // The launch screen is on top until then.
    const stopWaiting = onLaunchComplete(() => title.current?.focus({ preventScroll: true }))
    return () => {
      stopWaiting()
      release()
      if (before instanceof HTMLElement) before.focus({ preventScroll: true })
    }
  }, [leaving])

  useEffect(() => {
    // Leaving for the store after all makes the line untrue.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') setFailed(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stopWatching.current?.()
    }
  }, [])

  function openStore() {
    track({ name: 'update_store_tapped' })
    setFailed(false)
    stopWatching.current?.()
    const stop = watchStoreOpening(() => setFailed(true))
    stopWatching.current = stop
    openInSystemBrowser(ios ? APP_STORE_LISTING_URL : PLAY_STORE_LISTING_URL).catch(() => {
      stop()
      setFailed(true)
    })
  }

  return (
    <div
      ref={screen}
      className={`update-gate${leaving ? ' is-leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-gate-title"
      aria-describedby="update-gate-message"
    >
      <div className="update-gate-body">
        <div className="update-gate-copy">
          {wordmark && <img src={wordmark} alt="" className="update-gate-logo" />}
          <h1 id="update-gate-title" ref={title} tabIndex={-1}>
            Time to update
          </h1>
          <p id="update-gate-message">
            This version of Decanti is too old to keep working. Update to carry on. Your wines stay where they are.
          </p>
        </div>
      </div>
      <button type="button" className="btn primary update-gate-btn" onClick={openStore}>
        Update Decanti
      </button>
      {/* The room for the line is always there, so the button doesn't move when it shows. */}
      <div className="update-gate-failure">
        <p aria-hidden="true">{failure}</p>
        <p role="status">{failed ? failure : ''}</p>
      </div>
    </div>
  )
}
