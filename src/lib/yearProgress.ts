import { BADGE_DEFINITIONS, computeBadgeProgress, tierRank, type BadgeTier } from './badges'
import type { BadgeTierSnapshot } from './badgeUnlocks'
import { JOURNEY_DEFINITIONS, matchingJourneyWines } from './journeys'
import { computeMonthlyChallengeProgress, MONTHLY_CHALLENGES } from './monthlyChallenges'
import {
  badgeXpFromEarnedLedger,
  JOURNEY_COMPLETE_XP,
  levelForXp,
  levelTitle,
  xpForWine,
} from './playerLevel'
import { triedWines } from './wishlist'
import { tastingDays } from './yearInWine'
import type { Wine } from '../types'

/**
 * The gamification part of "Your year in wine": levels gained, badge tiers
 * reached, journeys finished and monthly challenges done in one year.
 *
 * Nothing records when XP or a badge was earned, so this is worked out again
 * from the dates on the wines. Only badges that come from wines can be dated
 * that way; the rest (friends, invites, wishlist) keep their current tier on
 * both sides, so they never count as earned in the year.
 */

/** Badges whose tier follows from tried wines and their dates. */
const DATED_BADGES: ReadonlySet<string> = new Set(['first_pour', 'explorer', 'traveler', 'pathfinder'])

/**
 * The first month whose challenge was the one in today's list. Months before
 * it had other challenges, so they can't be scored with this list.
 */
export const CHALLENGES_SINCE = { year: 2026, month: 11 }

export interface YearBadgeStep {
  id: string
  title: string
  tier: BadgeTier
  /** Tiers climbed in the year, e.g. 2 for bronze to gold. */
  steps: number
}

export interface YearProgress {
  startLevel: number
  endLevel: number
  endTitle: string
  badges: YearBadgeStep[]
  /** Titles of journeys finished in the year. */
  journeys: string[]
  /** Titles of monthly challenges completed in the year, oldest first. */
  challenges: string[]
}

export interface YearProgressInput {
  /** The whole cellar, wishlist included. */
  wines: readonly Wine[]
  year: number
  /** Badge tiers held today; used for the badges that can't be dated. */
  earnedTiers: BadgeTierSnapshot
  completedJourneys: ReadonlySet<string>
  /** The level shown on the profile today, for a year still going. */
  currentLevel?: number
  now?: Date
}

/** Tried wines first tasted before a day, written YYYY-MM-DD. */
function triedBefore(wines: readonly Wine[], day: string): Wine[] {
  return triedWines([...wines]).filter((w) => {
    const first = tastingDays(w)[0]
    return first != null && first < day
  })
}

function journeysDone(wines: Wine[]): Set<string> {
  const done = new Set<string>()
  for (const def of JOURNEY_DEFINITIONS) {
    if (matchingJourneyWines(wines, def).length >= def.requiredWines) done.add(def.id)
  }
  return done
}

interface Snapshot {
  xp: number
  tiers: BadgeTierSnapshot
  journeys: Set<string>
}

function snapshotBefore(wines: readonly Wine[], day: string, earnedTiers: BadgeTierSnapshot): Snapshot {
  const tried = triedBefore(wines, day)
  const journeys = journeysDone(tried)
  const tiers: BadgeTierSnapshot = {}
  for (const badge of computeBadgeProgress({ wines: tried, friendCount: 0, completedJourneys: journeys })) {
    tiers[badge.id] = DATED_BADGES.has(badge.id) ? badge.tier : (earnedTiers[badge.id] ?? 'locked')
  }
  let xp = journeys.size * JOURNEY_COMPLETE_XP + badgeXpFromEarnedLedger(tiers)
  for (const wine of tried) xp += xpForWine(wine)
  return { xp, tiers, journeys }
}

export function buildYearProgress(input: YearProgressInput): YearProgress {
  const { wines, year, earnedTiers, completedJourneys, currentLevel } = input
  const now = input.now ?? new Date()
  const ongoing = year === now.getFullYear()
  const start = snapshotBefore(wines, `${year}-01-01`, earnedTiers)
  const end = snapshotBefore(wines, `${year + 1}-01-01`, earnedTiers)

  let endLevel = levelForXp(end.xp).level
  if (ongoing && currentLevel != null) endLevel = currentLevel
  const startLevel = Math.min(levelForXp(start.xp).level, endLevel)

  const badges: YearBadgeStep[] = []
  for (const def of BADGE_DEFINITIONS) {
    if (!DATED_BADGES.has(def.id)) continue
    const before = tierRank(start.tiers[def.id] ?? 'locked')
    const after = end.tiers[def.id] ?? 'locked'
    const steps = tierRank(after) - before
    if (steps > 0) badges.push({ id: def.id, title: def.title, tier: after, steps })
  }
  badges.sort((a, b) => tierRank(b.tier) - tierRank(a.tier))

  const journeys = JOURNEY_DEFINITIONS.filter((j) => end.journeys.has(j.id) && !start.journeys.has(j.id)).map(
    (j) => j.title,
  )

  const challenges: string[] = []
  const lastMonth = ongoing ? now.getMonth() : 11
  for (let month = 0; month <= lastMonth; month++) {
    if (year < CHALLENGES_SINCE.year || (year === CHALLENGES_SINCE.year && month < CHALLENGES_SINCE.month)) continue
    const challenge = MONTHLY_CHALLENGES[month]!
    const progress = computeMonthlyChallengeProgress(challenge, [...wines], completedJourneys, new Date(year, month, 15))
    if (progress.complete) challenges.push(challenge.title)
  }

  return { startLevel, endLevel, endTitle: levelTitle(endLevel), badges, journeys, challenges }
}

/** Whether there's anything for the progress slide to show. */
export function hasYearProgress(progress: YearProgress | null | undefined): progress is YearProgress {
  if (!progress) return false
  return (
    progress.endLevel > progress.startLevel ||
    progress.badges.length > 0 ||
    progress.journeys.length > 0 ||
    progress.challenges.length > 0
  )
}
