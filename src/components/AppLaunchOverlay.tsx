import { useLayoutEffect, useRef, useState } from 'react'
import { isNativeApp, nativePlatform } from '../lib/platform'
import { registerLaunchOverlay, type LaunchOverlayPhase } from '../lib/nativeSplash'
import { THEME_META, THEME_OPTIONS } from '../lib/themes'
import { useAppTheme } from '../lib/useAppTheme'
import { BrandMark } from './BrandMark'

export function AppLaunchOverlay() {
  const theme = useAppTheme()
  const [phase, setPhase] = useState<LaunchOverlayPhase>(() =>
    isNativeApp() ? 'visible' : 'done',
  )

  const logoRef = useRef<HTMLImageElement>(null)

  useLayoutEffect(() => {
    if (!isNativeApp()) return
    registerLaunchOverlay({
      ready: async () => {
        await logoRef.current?.decode()
      },
      exit: () => setPhase('exiting'),
      done: () => setPhase('done'),
    })
    return () => registerLaunchOverlay(null)
  }, [])

  if (phase === 'done') return null

  const wordmark = THEME_OPTIONS.find((item) => item.id === theme)?.wordmarkSrc

  return (
    <div
      className={`app-launch-overlay ${phase === 'exiting' ? 'app-launch-overlay--exit' : ''}`}
      style={{ backgroundColor: THEME_META[theme] }}
      aria-hidden="true"
    >
      {wordmark ? (
        <img
          ref={logoRef}
          src={wordmark}
          alt=""
          className={`app-launch-logo ${nativePlatform() === 'android' ? 'app-launch-logo--android' : ''}`}
          decoding="sync"
        />
      ) : (
        <BrandMark size={88} />
      )}
    </div>
  )
}
