import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RANKING_PREFERENCE_OPTIONS } from '../lib/ranking'
import { scrollEdgeOf, type ScrollEdge } from '../lib/scrollEdge'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import type { RankingPreference } from '../types'

interface Props {
  onChoose: (preference: RankingPreference) => void
  /** "Not now": saves nothing; the caller snoozes the question. */
  onSkip: () => void
  /** Closed without an answer, by a tab tap: asked again on the next launch. */
  onLater: () => void
  busy?: boolean
}

export function RankingPreferenceModal({ onChoose, onSkip, onLater, busy = false }: Props) {
  const later = useRef(false)
  const exit = useDialogExit(() => (later.current ? onLater() : onSkip()))
  const closeDialog = exit.close
  useTabTap({
    // Already fading after "Not now": that answer counts.
    close: () => (exit.closingClass ? onSkip() : onLater()),
    slideClose: () => {
      later.current = !exit.closingClass
      closeDialog()
    },
    busy: () => busy,
  })
  const bodyRef = useRef<HTMLDivElement>(null)
  // At large text sizes the choices scroll above the pinned footer; a divider
  // then shows there is more above "Not now", and a fade at the bottom edge
  // shows until the last choice is in view (#381).
  const [edge, setEdge] = useState<ScrollEdge>({ scrolls: false, moreBelow: false })

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const measure = () => {
      const next = scrollEdgeOf(body)
      setEdge((prev) => (prev.scrolls === next.scrolls && prev.moreBelow === next.moreBelow ? prev : next))
    }
    measure()
    body.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(body)
    return () => {
      body.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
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
        <div className={`ranking-onboarding-body${edge.moreBelow ? ' has-more-below' : ''}`} ref={bodyRef}>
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
        <div className={`ranking-onboarding-footer${edge.scrolls ? ' is-divided' : ''}`}>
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
