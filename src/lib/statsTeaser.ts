import { compositeScore } from './ranking'
import { formatScore } from './scoreScale'
import type { RankingPreference, Wine } from '../types'

/** Rated wines before Stats sells Pro; below this it shows progress instead. */
export const STATS_TEASER_MIN_RATED = 3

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
  const byType = new Map<string, number[]>()
  for (const wine of rated) {
    byType.set(wine.type, [...(byType.get(wine.type) ?? []), compositeScore(wine, pref)])
  }
  const averages = [...byType.entries()]
    .map(([type, scores]) => ({ type, avg: scores.reduce((a, b) => a + b, 0) / scores.length, n: scores.length }))
    .sort((a, b) => b.avg - a.avg || b.n - a.n)
  const overall = rated.reduce((sum, wine) => sum + compositeScore(wine, pref), 0) / rated.length
  const top = averages[0]
  if (averages.length > 1 && top.avg - overall >= 0.25) {
    const gap = formatScore(top.avg - overall)
    return `You rate ${top.type.toLowerCase()} wines ${gap} ${gap === '1' ? 'point' : 'points'} above your average.`
  }
  return `Your usual score is ${formatScore(overall)} across ${rated.length} wines.`
}
