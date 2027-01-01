import { groupWines } from './insightGroups'
import { bestType } from './insightHero'
import { compositeScore } from './ranking'
import { formatAverageNumber, shownAverage } from './scoreScale'
import { gapBetween } from './valueInsights'
import type { RankingPreference, Wine } from '../types'

/**
 * One true line from the person's own cellar, shown in the clear above the
 * blurred stats so the locked tab says something about them.
 */
export function statsTeaserHook(wines: readonly Wine[], pref: RankingPreference): string {
  const rated = wines.filter((wine) => wine.status !== 'wishlist' && compositeScore(wine, pref) > 0)
  if (rated.length === 0) return 'Rate a few wines and see what your palate is telling you.'
  if (rated.length < 3) {
    const left = 3 - rated.length
    return `Rate ${left} more ${left === 1 ? 'wine' : 'wines'} and your taste profile starts to take shape.`
  }
  const { groups } = groupWines(rated, (wine) => wine.type, pref)
  const overall = shownAverage(rated.reduce((sum, wine) => sum + compositeScore(wine, pref), 0) / rated.length)
  // The same rules as the screen behind the lock: never a claim from a wine or two.
  const best = bestType(groups)
  if (best && best.avg - overall >= 0.25 - 1e-9) {
    const gap = formatAverageNumber(gapBetween(best.avg, overall))
    return `You rate ${best.label.toLowerCase()} wines ${gap} ${gap === '1' ? 'point' : 'points'} above your average.`
  }
  return `Your usual score is ${formatAverageNumber(overall)} across ${rated.length} wines.`
}
