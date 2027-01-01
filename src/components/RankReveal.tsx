import { useEffect } from 'react'
import { compositeScore } from '../lib/ranking'
import { rankHeadline, type RankPlacement } from '../lib/rankReveal'
import { formatScore, scoreTextStyle } from '../lib/scoreScale'
import { useTabTap } from '../lib/tabTap'
import type { RankingPreference, Wine } from '../types'
import { WineTypePill } from './WineTypePill'
import { IconShare } from './icons/UiIcons'

interface Props {
  wine: Wine
  placement: RankPlacement
  rankingPreference: RankingPreference
  onShare: () => void
  onAddAnother: () => void
  onRate: () => void
  onClose: () => void
}

function LadderRow({
  wine,
  rank,
  pref,
  current = false,
}: {
  wine: Wine
  rank: number
  pref: RankingPreference
  current?: boolean
}) {
  const score = compositeScore(wine, pref)
  return (
    <li className={`rank-reveal-row${current ? ' is-current' : ''}`}>
      <span className="rank-reveal-rank">#{rank}</span>
      <span className="rank-reveal-name">
        {wine.name}
        {wine.vintage ? <span className="rank-reveal-vintage"> {wine.vintage}</span> : null}
      </span>
      <span className="rank-reveal-score score-text" style={scoreTextStyle(score)}>
        {formatScore(score)}
      </span>
    </li>
  )
}

/**
 * Shown right after a tried wine is saved: where it landed among the person's
 * rated wines, with the bottles either side. This is the payoff for logging.
 */
export function RankReveal({
  wine,
  placement,
  rankingPreference,
  onShare,
  onAddAnother,
  onRate,
  onClose,
}: Props) {
  useTabTap({ close: onClose })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const { rank, above, below, newTop } = placement
  const rated = rank != null
  const shareFirst = rated && (newTop || rank <= 3)

  return (
    <div
      className="rank-reveal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="rank-reveal-panel" role="dialog" aria-modal="true" aria-labelledby="rank-reveal-title">
        <div className="share-sheet-grab" aria-hidden="true" />
        <div className="rank-reveal-body">
          <div className="rank-reveal-wine">
            <WineTypePill type={wine.type} />
            <span className="rank-reveal-wine-name">{wine.name}</span>
          </div>
          <h2 id="rank-reveal-title" className={`rank-reveal-title${newTop ? ' is-top' : ''}`}>
            {rankHeadline(placement)}
          </h2>

          {rated ? (
            <>
              {above && rank != null && (
                <p className="rank-reveal-lead">
                  Just behind your {above.name}.
                </p>
              )}
              {!above && below && (
                <p className="rank-reveal-lead">Ahead of your {below.name}.</p>
              )}
              <ol className="rank-reveal-ladder" aria-label="Where it ranks">
                {above && <LadderRow wine={above} rank={rank - 1} pref={rankingPreference} />}
                <LadderRow wine={wine} rank={rank} pref={rankingPreference} current />
                {below && <LadderRow wine={below} rank={rank + 1} pref={rankingPreference} />}
              </ol>
            </>
          ) : (
            <p className="rank-reveal-lead">
              {placement.total > 0
                ? 'Rate it to see where it ranks against your other wines.'
                : 'Rate it to start your ranking.'}
            </p>
          )}
        </div>

        <div className="rank-reveal-footer">
          <div className="rank-reveal-actions">
            {rated ? (
              <button
                type="button"
                className={`btn ${shareFirst ? 'primary' : 'ghost'}`}
                onClick={onShare}
              >
                <IconShare size={18} /> Share it
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={onRate}>
                Rate it now
              </button>
            )}
            <button type="button" className={`btn ${shareFirst || !rated ? 'ghost' : 'primary'}`} onClick={onAddAnother}>
              Log another
            </button>
          </div>
          <button type="button" className="link-btn rank-reveal-done" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
