import { formatActivityTime } from '../lib/activityFeed'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { compositeScore } from '../lib/ranking'
import { formatScoreOutOf } from '../lib/scoreScale'
import type { RankingPreference, Wine } from '../types'
import { CloseButton } from './CloseButton'
import { MilestoneGlyph } from './icons/MilestoneGlyph'

interface Props {
  icon: string
  title: string
  /** What the stamp or journey stands for, and how far along it is. */
  hint: string
  emptyText?: string
  wines: Wine[]
  rankingPreference: RankingPreference
  onClose: () => void
  /** For a journey still open: the way to its next wine. */
  onLogWine?: () => void
}

export function StampWinesModal({ icon, title, hint, emptyText, wines, rankingPreference, onClose, onLogWine }: Props) {
  const exit = useDialogExit(onClose)
  useTabTap({ close: onClose, slideClose: exit.close })
  return (
    <div
      className={`modal-backdrop${exit.closingClass}`}
      onMouseDown={(e) => e.target === e.currentTarget && exit.close()}
    >
      <div className="modal stamp-wines-modal" role="dialog" aria-modal="true" aria-labelledby="stamp-wines-title">
        <div className="modal-header">
          <div className="modal-header-titles">
            <h2 id="stamp-wines-title">
              <span className="stamp-wines-modal-icon" aria-hidden="true">
                <MilestoneGlyph icon={icon} />
              </span>{' '}
              {title}
            </h2>
            <p className="modal-destination-hint">{hint}</p>
          </div>
          <CloseButton onClick={exit.close} />
        </div>
        {wines.length === 0 ? (
          <p className="passport-empty">{emptyText ?? 'No wines here yet.'}</p>
        ) : (
          <ol className="stamp-wines-list">
            {wines.map((wine) => {
              const name = [wine.name, wine.vintage].filter(Boolean).join(' ')
              const score = compositeScore(wine, rankingPreference)
              return (
                <li key={wine.id} className="stamp-wine-row">
                  <div className="stamp-wine-copy">
                    <p className="stamp-wine-name">{name}</p>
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
          {onLogWine ? (
            <button type="button" className="btn primary" onClick={onLogWine}>
              Log a wine
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={exit.close}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
