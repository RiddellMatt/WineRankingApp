import { completedJourneyCount } from './journeys'
import { countDrinkLocations, countOriginCountries } from './wineGeo'
import { triedWines, wishlistWines } from './wishlist'
import type { Wine } from '../types'
import { APP_NAME } from '../brand'

export type BadgeTier = 'locked' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond'

/** Goals for bronze, silver, gold, platinum and diamond, in that order. */
export type BadgeThresholds = [number, number, number, number, number]

/**
 * Tier goals (bronze → silver → gold → platinum → diamond) per badge. Bronze comes early so a new cellar
 * earns something in its first session; diamond stays reachable.
 * Mirrored on the server in private.badge_tier_requirement: change both together,
 * and keep every goal at or below the server's until the migration is live.
 */
export const BADGE_THRESHOLDS = {
  first_pour: [1, 10, 25, 50, 100],
  explorer: [2, 5, 10, 15, 20],
  curator: [3, 10, 25, 35, 50],
  traveler: [3, 10, 25, 35, 50],
  social: [1, 5, 15, 20, 30],
  /** Diamond means every journey in JOURNEY_DEFINITIONS (10 today). */
  pathfinder: [1, 3, 6, 8, 10],
  host: [1, 3, 10, 15, 25],
} as const satisfies Record<string, readonly [number, number, number, number, number]>

export interface BadgeDefinition {
  id: string
  title: string
  description: string
  icon: string
  /** Thresholds for bronze → diamond. Index 0 = bronze, etc. */
  thresholds: BadgeThresholds
}

export interface BadgeProgress {
  id: string
  title: string
  description: string
  icon: string
  tier: BadgeTier
  current: number
  nextThreshold: number | null
  progressLabel: string
}

export interface BadgeInput {
  wines: Wine[]
  friendCount: number
  /** Permanent journey completions for Pathfinder badge */
  completedJourneys?: ReadonlySet<string>
  /** Invites that led to a new account rating a wine. */
  referralCount?: number
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    id: 'first_pour',
    title: 'First Pour',
    description: 'Log wines to your cellar',
    icon: '🍷',
    thresholds: [...BADGE_THRESHOLDS.first_pour],
  },
  {
    id: 'explorer',
    title: 'Globetrotter',
    description: 'Try wines from different countries',
    icon: '🌍',
    thresholds: [...BADGE_THRESHOLDS.explorer],
  },
  {
    id: 'curator',
    title: 'Curator',
    description: 'Build your want-to-try list',
    icon: '📋',
    thresholds: [...BADGE_THRESHOLDS.curator],
  },
  {
    id: 'traveler',
    title: 'Traveler',
    description: 'Log where you drank it — cities & trips count',
    icon: '✈️',
    thresholds: [...BADGE_THRESHOLDS.traveler],
  },
  {
    id: 'social',
    title: 'Social',
    description: `Connect with friends on ${APP_NAME}`,
    icon: '👥',
    thresholds: [...BADGE_THRESHOLDS.social],
  },
  {
    id: 'pathfinder',
    title: 'Pathfinder',
    description: 'Complete passport journeys',
    icon: '🧭',
    thresholds: [...BADGE_THRESHOLDS.pathfinder],
  },
  {
    id: 'host',
    title: 'Host',
    description: 'Friends who joined with your invite and rated a wine',
    icon: '🥂',
    thresholds: [...BADGE_THRESHOLDS.host],
  },
]

/** Lowest to highest. A tier's index is its rank (locked = 0, diamond = 5), as stored in user_badge_tiers.tier_rank. */
export const TIER_ORDER: readonly BadgeTier[] = ['locked', 'bronze', 'silver', 'gold', 'platinum', 'diamond']

/** Earned tiers, lowest first. */
export const EARNED_TIERS: readonly BadgeTier[] = TIER_ORDER.slice(1)

export function tierRank(tier: BadgeTier): number {
  return Math.max(0, TIER_ORDER.indexOf(tier))
}

export function tierFromRank(rank: number): BadgeTier {
  return TIER_ORDER[Math.min(Math.max(Math.trunc(rank) || 0, 0), TIER_ORDER.length - 1)]
}

/**
 * user_badge_tiers.tier as builds without platinum read it. They don't know
 * platinum, so it is stored there as gold, and tier_rank keeps the real tier.
 */
export function legacyTierLabel(tier: BadgeTier): BadgeTier {
  return tier === 'platinum' ? 'gold' : tier
}

function tierForValue(value: number, thresholds: BadgeThresholds): BadgeTier {
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (value >= thresholds[i]) return EARNED_TIERS[i]
  }
  return 'locked'
}

function nextThreshold(
  value: number,
  thresholds: BadgeThresholds,
): number | null {
  for (const t of thresholds) {
    if (value < t) return t
  }
  return null
}

function badgeValue(id: string, input: BadgeInput): number {
  const tried = triedWines(input.wines)
  switch (id) {
    case 'first_pour':
      return tried.length
    case 'explorer':
      return countOriginCountries(tried).length
    case 'curator':
      return wishlistWines(input.wines).length
    case 'traveler':
      return countDrinkLocations(tried).length
    case 'social':
      return input.friendCount
    case 'pathfinder':
      return completedJourneyCount(input.completedJourneys ?? new Set())
    case 'host':
      return input.referralCount ?? 0
    default:
      return 0
  }
}

export function computeBadgeProgress(input: BadgeInput): BadgeProgress[] {
  return BADGE_DEFINITIONS.map((def) => {
    const current = badgeValue(def.id, input)
    const tier = tierForValue(current, def.thresholds)
    const next = nextThreshold(current, def.thresholds)
    const progressLabel =
      tier === 'diamond'
        ? 'Max tier'
        : next != null
          ? `${current} / ${next}`
          : `${current}`

    return {
      id: def.id,
      title: def.title,
      description: def.description,
      icon: def.icon,
      tier,
      current,
      nextThreshold: next,
      progressLabel,
    }
  })
}

export function tierLabel(tier: BadgeTier): string {
  if (tier === 'locked') return 'Locked'
  return tier.charAt(0).toUpperCase() + tier.slice(1)
}

export function compareTiers(a: BadgeTier, b: BadgeTier): number {
  return tierRank(a) - tierRank(b)
}

export function maxTier(a: BadgeTier, b: BadgeTier): BadgeTier {
  return compareTiers(a, b) >= 0 ? a : b
}

/** Next count needed to reach the tier above `tier`. */
export function nextThresholdAfterTier(
  tier: BadgeTier,
  thresholds: BadgeThresholds,
): number | null {
  return thresholds[tierRank(tier)] ?? null
}
