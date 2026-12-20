import { useEffect } from 'react'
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
        <button type="button" className="link-btn ranking-onboarding-skip" disabled={busy} onClick={exit.close}>
          Not now
        </button>
      </div>
    </div>
  )
}
