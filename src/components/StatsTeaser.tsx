import { useMemo } from 'react'
import { APP_NAME_PRO } from '../brand'
import { compositeScore } from '../lib/ranking'
import { statsTeaserHook } from '../lib/statsTeaser'
import type { RankingPreference, Wine, WineType } from '../types'
import { Insights } from './Insights'
import { IconLock } from './icons/UiIcons'

interface Props {
  wines: Wine[]
  rankingPreference: RankingPreference
  onUpgrade: () => void
  onLogWine: () => void
}

/** Rated wines before the tab sells Pro; below this it shows progress instead. */
export const STATS_TEASER_MIN_RATED = 3

/** A believable cellar to blur behind the lock until the person has their own. */
function sampleCellar(): Wine[] {
  const rows: [string, WineType, string, string, number, number][] = [
    ['Barolo', 'Red', 'Nebbiolo', 'Piedmont', 9, 65],
    ['Sancerre', 'White', 'Sauvignon Blanc', 'Loire', 8, 32],
    ['Rioja Reserva', 'Red', 'Tempranillo', 'Rioja', 7.5, 24],
    ['Champagne Brut', 'Sparkling', 'Chardonnay', 'Champagne', 8.5, 55],
    ['Côtes de Provence', 'Rosé', 'Grenache', 'Provence', 6.5, 19],
    ['Malbec', 'Red', 'Malbec', 'Mendoza', 7, 16],
  ]
  return rows.map(([name, type, varietal, region, score, bottle], index) => ({
    id: `sample-${index}`,
    name,
    winery: '',
    vintage: null,
    type,
    varietal,
    region,
    bottlePrice: bottle,
    glassPrice: null,
    price: bottle,
    ratingEnjoyment: score,
    ratingValue: null,
    rating: score,
    notes: '',
    purchasedAt: '',
    status: 'tried',
    addedAt: index,
  })) as unknown as Wine[]
}

/**
 * The locked Stats tab. The person's own charts sit blurred behind one line
 * about their palate, so the upgrade is about them, not a feature list.
 * Until they have rated a few wines there is nothing of theirs to sell, so the
 * card shows progress and asks for the next wine instead.
 */
export function StatsTeaser({ wines, rankingPreference, onUpgrade, onLogWine }: Props) {
  const rated = wines.filter((wine) => compositeScore(wine, rankingPreference) > 0)
  const ready = rated.length >= STATS_TEASER_MIN_RATED
  const preview = useMemo(() => (ready ? wines : sampleCellar()), [ready, wines])
  const hook = statsTeaserHook(wines, rankingPreference)
  const count = Math.min(rated.length, STATS_TEASER_MIN_RATED)

  return (
    <section className="stats-teaser">
      <div className="stats-teaser-preview" aria-hidden="true" inert>
        <Insights wines={preview} rankingPreference={rankingPreference} />
      </div>
      {ready ? (
        <div className="stats-teaser-card">
          <span className="stats-teaser-lock" aria-hidden="true">
            <IconLock size={20} />
          </span>
          <h2>Your palate, decoded</h2>
          <p className="stats-teaser-hook">{hook}</p>
          <p className="stats-teaser-sub">
            See your best-value bottles, how each price range rates, and your taste by type, country, and grape with{' '}
            {APP_NAME_PRO}.
          </p>
          <button type="button" className="btn primary" onClick={onUpgrade}>
            See my stats
          </button>
        </div>
      ) : (
        <div className="stats-teaser-card">
          <h2>Your taste profile</h2>
          <p className="stats-teaser-sub">
            Rate {STATS_TEASER_MIN_RATED} wines and we'll show what you love, how your scores compare by price and your
            best-value bottles.
          </p>
          <div
            className="stats-teaser-progress"
            role="progressbar"
            aria-label="Wines rated"
            aria-valuemin={0}
            aria-valuemax={STATS_TEASER_MIN_RATED}
            aria-valuenow={count}
            aria-valuetext={`${count} of ${STATS_TEASER_MIN_RATED} wines rated`}
          >
            <span style={{ width: `${(count / STATS_TEASER_MIN_RATED) * 100}%` }} />
          </div>
          <p className="stats-teaser-count" aria-hidden="true">
            {count} of {STATS_TEASER_MIN_RATED} rated
          </p>
          <button type="button" className="btn primary" onClick={onLogWine}>
            {rated.length === 0 ? 'Log your first wine' : 'Log another wine'}
          </button>
          <button type="button" className="link-btn stats-teaser-pro-link" onClick={onUpgrade}>
            What's in {APP_NAME_PRO}?
          </button>
        </div>
      )}
    </section>
  )
}
