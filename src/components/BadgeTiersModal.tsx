import { useEffect } from 'react'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { BADGE_DEFINITIONS, EARNED_TIERS, tierLabel } from '../lib/badges'
import { lockAppScroll } from '../lib/lockAppScroll'
import { CloseButton } from './CloseButton'

interface Props {
  onClose: () => void
}

export function BadgeTiersModal({ onClose }: Props) {
  const exit = useDialogExit(onClose)
  useTabTap({ close: onClose, slideClose: exit.close })
  useEffect(() => lockAppScroll(), [])

  return (
    <div
      className={`modal-backdrop badge-tiers-backdrop${exit.closingClass}`}
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && exit.close()}
    >
      <div className="modal badge-tiers-modal" role="dialog" aria-labelledby="badge-tiers-title">
        <div className="modal-header">
          <h2 id="badge-tiers-title">Badge tiers</h2>
          <CloseButton onClick={exit.close} />
        </div>
        <div className="badge-tiers-body">
          <p>Every badge has five tiers. Each one has its own goals.</p>
          <ul className="badge-tiers-legend">
            {EARNED_TIERS.map((tier) => (
              <li key={tier} className={`badge-tiers-row badge-tier-${tier}`}>
                <span className="badge-tiers-name">{tierLabel(tier)}</span>
              </li>
            ))}
          </ul>
          <ul className="badge-tiers-goals" aria-label="Goals, bronze to diamond">
            {BADGE_DEFINITIONS.map((def) => (
              <li key={def.id} className="badge-tiers-goal">
                <span className="badge-tiers-goal-name">{def.title}</span>
                <span className="badge-tiers-goal-steps">{def.thresholds.join(' · ')}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
