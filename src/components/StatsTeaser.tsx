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
}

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
 */
export function StatsTeaser({ wines, rankingPreference, onUpgrade }: Props) {
  const rated = wines.filter((wine) => compositeScore(wine, rankingPreference) > 0)
  const preview = useMemo(() => (rated.length >= 3 ? wines : sampleCellar()), [rated.length, wines])
  const hook = statsTeaserHook(wines, rankingPreference)

  return (
    <section className="stats-teaser">
      <div className="stats-teaser-preview" aria-hidden="true" inert>
        <Insights wines={preview} rankingPreference={rankingPreference} />
      </div>
      <div className="stats-teaser-card">
        <span className="stats-teaser-lock" aria-hidden="true">
          <IconLock size={20} />
        </span>
        <h2>Your palate, decoded</h2>
        <p className="stats-teaser-hook">{hook}</p>
        <p className="stats-teaser-sub">
          See your best-value bottles, how each price range rates, and your taste by type, region, and grape with{' '}
          {APP_NAME_PRO}.
        </p>
        <button type="button" className="btn primary" onClick={onUpgrade}>
          See my stats
        </button>
      </div>
    </section>
  )
}
