import { compareByRank, compositeScore } from './ranking'
import type { RankingPreference, Wine } from '../types'

export interface RankPlacement {
  /** 1-based place among rated tried wines, or null when the wine has no score yet. */
  rank: number | null
  /** How many tried wines have a score. */
  total: number
  above: Wine | null
  below: Wine | null
  /** True when this save moved the wine into first place. */
  newTop: boolean
  /** True when this save moved the wine up into second or third place. */
  newPodium?: boolean
}

function rankedTried(list: readonly Wine[], pref: RankingPreference): Wine[] {
  return list
    .filter((wine) => wine.status !== 'wishlist' && compositeScore(wine, pref) > 0)
    .sort((a, b) => compareByRank(a, b, pref))
}

/** Where a just-saved wine landed, and its neighbours, for the reveal after saving. */
export function rankPlacement(
  before: readonly Wine[],
  saved: Wine,
  pref: RankingPreference,
): RankPlacement {
  const after = [...before.filter((wine) => wine.id !== saved.id), saved]
  const ranked = rankedTried(after, pref)
  const index = ranked.findIndex((wine) => wine.id === saved.id)
  if (index < 0) {
    return { rank: null, total: ranked.length, above: null, below: null, newTop: false }
  }
  const rankedBefore = rankedTried(before, pref)
  const previousTop = rankedBefore[0]
  const previousIndex = rankedBefore.findIndex((wine) => wine.id === saved.id)
  const rank = index + 1
  return {
    rank,
    total: ranked.length,
    above: ranked[index - 1] ?? null,
    below: ranked[index + 1] ?? null,
    newTop: index === 0 && previousTop?.id !== saved.id,
    newPodium: (rank === 2 || rank === 3) && (previousIndex < 0 || previousIndex + 1 > rank),
  }
}

/** True when a tried wine that was saved without a score now has its first one. */
export function isFirstScore(before: readonly Wine[], saved: Wine, pref: RankingPreference): boolean {
  const previous = before.find((wine) => wine.id === saved.id)
  return (
    previous != null &&
    previous.status !== 'wishlist' &&
    saved.status !== 'wishlist' &&
    compositeScore(previous, pref) <= 0 &&
    compositeScore(saved, pref) > 0
  )
}

/** One line that says what the place means. */
export function rankHeadline(placement: RankPlacement): string {
  const { rank, total, newTop } = placement
  if (rank == null) return 'Saved to your cellar'
  if (total === 1) return 'Your first ranked wine'
  if (newTop) return 'Your new #1'
  if (placement.newPodium && total > 3) return `New #${rank} of ${total} in your cellar`
  if (rank === 1) return 'Still your #1'
  if (rank === total) return `#${rank} of ${total}`
  return `#${rank} of ${total} in your cellar`
}
