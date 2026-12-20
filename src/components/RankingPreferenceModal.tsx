import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RANKING_PREFERENCE_OPTIONS } from '../lib/ranking'
import { useDialogExit } from '../lib/useSheetDismiss'
import type { RankingPreference } from '../types'

interface Props {
  onChoose: (preference: RankingPreference) => void
  /** "Not now": saves nothing; the caller snoozes the question. */
  onSkip: () => void
  busy?: boolean
}

export function RankingPreferenceModal({ onChoose, onSkip, busy = false }: Props) {
  const exit = useDialogExit(onSkip)
  const closeDialog = exit.close
  const bodyRef = useRef<HTMLDivElement>(null)
  // At large text sizes the choices scroll above the pinned footer; a divider
  // then shows there is more above "Not now".
  const [bodyScrolls, setBodyScrolls] = useState(false)

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const measure = () => setBodyScrolls(body.scrollHeight > body.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (busy) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDialog()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, closeDialog])

  return (
    <div className={`modal-backdrop ranking-onboarding-backdrop${exit.closingClass}`}>
      <div className="modal ranking-onboarding" role="dialog" aria-modal="true" aria-labelledby="ranking-onboarding-title">
        <div className="ranking-onboarding-body" ref={bodyRef}>
          <div className="modal-header">
            <h2 id="ranking-onboarding-title">Personalize your rankings</h2>
          </div>
          <p className="ranking-onboarding-lead">You have rated a few wines. What matters most when you rank them?</p>
          <div className="ranking-preference-list">
            {RANKING_PREFERENCE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="ranking-preference-card"
                disabled={busy}
                onClick={() => onChoose(option.value)}
              >
                <span className="ranking-preference-title">{option.title}</span>
                <span className="ranking-preference-desc">{option.description}</span>
              </button>
            ))}
          </div>
        </div>
        {/* Pinned under the choices, so the way out shows even at large text sizes. */}
        <div className={`ranking-onboarding-footer${bodyScrolls ? ' is-divided' : ''}`}>
          <p className="ranking-onboarding-note">
            Skip it and both count equally. Change it any time in More → Ranking preference.
          </p>
          <button type="button" className="link-btn ranking-onboarding-skip" disabled={busy} onClick={exit.close}>
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
