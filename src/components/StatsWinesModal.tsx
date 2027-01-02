import { useEffect } from 'react'
import { lockAppScroll } from '../lib/lockAppScroll'
import { formatScore } from '../lib/scoreScale'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { formatWinePriceSummary } from '../lib/winePrice'
import type { Wine } from '../types'
import { CloseButton } from './CloseButton'

export interface StatsWines {
  title: string
  /** "7 wines, average 8.4" */
  hint: string
  wines: Wine[]
  /** The score the figure that was tapped is made of. */
  score: (wine: Wine) => number
}

/** The wines behind a price range, a row or a score column on Stats, highest score first. */
export function StatsWinesModal({ title, hint, wines, score, onClose }: StatsWines & { onClose: () => void }) {
  const exit = useDialogExit(onClose)
  useTabTap({ close: onClose, slideClose: exit.close })
  useEffect(() => lockAppScroll(), [])
  const ordered = [...wines].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))

  return (
    <div
      className={`modal-backdrop${exit.closingClass}`}
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && exit.close()}
    >
      <div className="modal stamp-wines-modal" role="dialog" aria-modal="true" aria-labelledby="stats-wines-title">
        <div className="modal-header">
          <div className="modal-header-titles">
            <h2 id="stats-wines-title">{title}</h2>
            <p className="modal-destination-hint">{hint}</p>
          </div>
          <CloseButton onClick={exit.close} />
        </div>
        <ol role="list" className="stamp-wines-list">
          {ordered.map((wine) => (
            <li key={wine.id} className="stamp-wine-row">
              <div className="stamp-wine-copy">
                <p className="stamp-wine-name">{[wine.name, wine.vintage].filter(Boolean).join(' ')}</p>
                <p className="stamp-wine-winery">{formatWinePriceSummary(wine) ?? 'No price'}</p>
              </div>
              <span className={`stats-wine-score${score(wine) > 0 ? '' : ' is-missing'}`}>
                {score(wine) > 0 ? formatScore(score(wine)) : 'Not rated'}
              </span>
            </li>
          ))}
        </ol>
        <div className="modal-actions">
          <button type="button" className="btn primary" onClick={exit.close}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
