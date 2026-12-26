import { formatActivityTime } from '../lib/activityFeed'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { compositeScore } from '../lib/ranking'
import { formatScoreOutOf } from '../lib/scoreScale'
import type { PassportStamp } from '../lib/passportAtlas'
import type { RankingPreference, Wine } from '../types'
import { CloseButton } from './CloseButton'
import { MilestoneGlyph } from './icons/MilestoneGlyph'

interface Props {
  stamp: PassportStamp
  wines: Wine[]
  rankingPreference: RankingPreference
  onClose: () => void
}

export function StampWinesModal({ stamp, wines, rankingPreference, onClose }: Props) {
  const exit = useDialogExit(onClose)
  useTabTap({ close: onClose, slideClose: exit.close })
  return (
    <div
      className={`modal-backdrop${exit.closingClass}`}
      onMouseDown={(e) => e.target === e.currentTarget && exit.close()}
    >
      <div className="modal stamp-wines-modal" role="dialog" aria-labelledby="stamp-wines-title">
        <div className="modal-header">
          <div className="modal-header-titles">
            <h2 id="stamp-wines-title">
              <span className="stamp-wines-modal-icon" aria-hidden="true">
                <MilestoneGlyph icon={stamp.icon} />
              </span>{' '}
              {stamp.label}
            </h2>
            <p className="modal-destination-hint">
              {stamp.kind === 'journey' ? stamp.detail : `${wines.length} wines`}
            </p>
          </div>
          <CloseButton onClick={exit.close} />
        </div>
        {wines.length === 0 ? (
          <p className="passport-empty">No wines in this stamp yet.</p>
        ) : (
          <ol className="stamp-wines-list">
            {wines.map((wine) => {
              const title = [wine.name, wine.vintage].filter(Boolean).join(' ')
              const score = compositeScore(wine, rankingPreference)
              return (
                <li key={wine.id} className="stamp-wine-row">
                  <div className="stamp-wine-copy">
                    <p className="stamp-wine-name">{title}</p>
                    {wine.winery?.trim() && <p className="stamp-wine-winery">{wine.winery.trim()}</p>}
                  </div>
                  <div className="stamp-wine-meta">
                    {score > 0 && <span className="stamp-wine-rating">{formatScoreOutOf(score)}</span>}
                    <span className="stamp-wine-when">{formatActivityTime(wine.addedAt)}</span>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
        <div className="modal-actions">
          <button type="button" className="btn primary" onClick={exit.close}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
