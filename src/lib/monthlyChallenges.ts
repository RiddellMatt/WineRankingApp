import type { Wine } from '../types'
import { triedWines } from './wishlist'
import { wineOriginCountry } from './wineGeo'
import { JOURNEY_DEFINITIONS, matchingJourneyWines, wineMatchesJourney } from './journeys'

export type MonthlyChallengeKind =
  | 'new_varietals'
  | 'with_friend'
  | 'tagged_tasting'
  | 'journey_wines'
  | 'new_countries'
  | 'styles'
  | 'new_places'
  | 'taste_profile'
  | 'new_regions'
  | 'value_rating'
  | 'aged'
  | 'sparkling'

export interface MonthlyChallengeDefinition {
  id: string
  kind: MonthlyChallengeKind
  /** Stored key for MilestoneGlyph, which draws it as a line icon. */
  icon: string
  title: string
  description: string
  target: number
}

export interface MonthlyChallengeProgress {
  current: number
  target: number
  complete: boolean
  percent: number
  progressLabel: string
}

export interface MonthlyChallengeFriendRow {
  id: string
  name: string
  avatarUrl?: string
  percent: number
  current: number
  target: number
  complete: boolean
  isYou: boolean
}

/** A wine at least this many years past its vintage counts for "Time in the bottle". */
export const AGED_WINE_YEARS = 10

/**
 * One challenge per calendar month, January first, so a year never repeats one.
 * Each rewards variety or care (new grapes, notes, sharing a bottle) rather than
 * how much you drink, and the targets stay small.
 */
export const MONTHLY_CHALLENGES: readonly MonthlyChallengeDefinition[] = [
  {
    id: 'monthly-new-grapes',
    kind: 'new_varietals',
    icon: '🍇',
    title: 'New grapes',
    description: 'Try grapes you have not logged before',
    target: 2,
  },
  {
    id: 'monthly-with-friend',
    kind: 'with_friend',
    icon: '👥',
    title: 'Share a bottle',
    description: 'Log a wine with a friend tagged on it',
    target: 1,
  },
  {
    id: 'monthly-tags',
    kind: 'tagged_tasting',
    icon: '🏷',
    title: 'Flavor notes',
    description: 'Add tasting tags to the wines you log',
    target: 3,
  },
  {
    id: 'monthly-journey',
    kind: 'journey_wines',
    icon: '🧭',
    title: 'Trail progress',
    description: 'Log wines that count toward an open journey',
    target: 3,
  },
  {
    id: 'monthly-countries',
    kind: 'new_countries',
    icon: '🌍',
    title: 'New horizons',
    description: 'Try wines from countries you have not logged before',
    target: 2,
  },
  {
    id: 'monthly-styles',
    kind: 'styles',
    icon: '🍷',
    title: 'Style sampler',
    description: 'Log different styles: red, white, rosé, sparkling and more',
    target: 3,
  },
  {
    id: 'monthly-places',
    kind: 'new_places',
    icon: '✈',
    title: 'New spots',
    description: 'Log wines at restaurants, bars or other places you have not logged before',
    target: 2,
  },
  {
    id: 'monthly-taste',
    kind: 'taste_profile',
    icon: '🎚',
    title: 'Dial it in',
    description: 'Set your own taste profile on the wines you log',
    target: 3,
  },
  {
    id: 'monthly-regions',
    kind: 'new_regions',
    icon: '🌄',
    title: 'Off the map',
    description: 'Try wines from regions you have not logged before',
    target: 2,
  },
  {
    id: 'monthly-value',
    kind: 'value_rating',
    icon: '⚖',
    title: 'Worth it?',
    description: 'Rate the value of the wines you log',
    target: 3,
  },
  {
    id: 'monthly-aged',
    kind: 'aged',
    icon: '⏳',
    title: 'Time in the bottle',
    description: `Try a wine at least ${AGED_WINE_YEARS} years past its vintage`,
    target: 1,
  },
  {
    id: 'monthly-sparkling',
    kind: 'sparkling',
    icon: '🥂',
    title: 'Bubbles',
    description: 'Try sparkling wines',
    target: 2,
  },
]

export function monthKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function monthDisplayLabel(date: Date = new Date()): string {
  return date.toLocaleString(undefined, { month: 'long', year: 'numeric' })
}

export function challengeForMonth(date: Date = new Date()): MonthlyChallengeDefinition {
  return MONTHLY_CHALLENGES[date.getMonth()]!
}

function monthRangeMs(key: string): { start: number; end: number } {
  const [y, m] = key.split('-').map(Number)
  const start = new Date(y!, m! - 1, 1).getTime()
  const end = new Date(y!, m!, 1).getTime()
  return { start, end }
}

function winesAddedInMonth(wines: Wine[], key: string): Wine[] {
  const { start, end } = monthRangeMs(key)
  return triedWines(wines).filter((w) => w.addedAt >= start && w.addedAt < end)
}

function normalizedText(value: string | null | undefined): string | null {
  const text = value?.trim().toLowerCase()
  return text ? text : null
}

/**
 * Distinct values among this month's wines that no wine logged before the
 * month had, such as a grape or a country tried for the first time.
 */
function countNewInMonth(
  wines: Wine[],
  key: string,
  valueOf: (wine: Wine) => string | null,
): number {
  const { start } = monthRangeMs(key)
  const before = new Set<string>()
  for (const w of triedWines(wines)) {
    if (w.addedAt >= start) continue
    const v = valueOf(w)
    if (v) before.add(v)
  }
  const fresh = new Set<string>()
  for (const w of winesAddedInMonth(wines, key)) {
    const v = valueOf(w)
    if (v && !before.has(v)) fresh.add(v)
  }
  return fresh.size
}

/**
 * Wines this month toward a journey that wasn't finished when the month began.
 * Journeys finished during the month still count, so the total never drops.
 */
function countJourneyWinesInMonth(wines: Wine[], key: string): number {
  const { start } = monthRangeMs(key)
  const before = triedWines(wines).filter((w) => w.addedAt < start)
  const openJourneys = JOURNEY_DEFINITIONS.filter(
    (j) => matchingJourneyWines(before, j).length < j.requiredWines,
  )
  let count = 0
  for (const w of winesAddedInMonth(wines, key)) {
    if (openJourneys.some((j) => wineMatchesJourney(w, j))) count += 1
  }
  return count
}

function progressFromCount(current: number, target: number): MonthlyChallengeProgress {
  const capped = Math.min(current, target)
  const complete = current >= target
  const percent = target > 0 ? Math.min(100, Math.round((capped / target) * 100)) : 0
  return {
    current: capped,
    target,
    complete,
    percent,
    progressLabel: complete ? 'Complete' : `${capped} / ${target}`,
  }
}

export function computeMonthlyChallengeProgress(
  challenge: MonthlyChallengeDefinition,
  wines: Wine[],
  refDate: Date = new Date(),
): MonthlyChallengeProgress {
  const key = monthKey(refDate)
  const inMonth = () => winesAddedInMonth(wines, key)
  let current = 0

  switch (challenge.kind) {
    case 'new_varietals':
      current = countNewInMonth(wines, key, (w) => normalizedText(w.varietal))
      break
    case 'with_friend':
      current = inMonth().filter((w) => (w.withFriendIds?.length ?? 0) > 0).length
      break
    case 'tagged_tasting':
      current = inMonth().filter((w) => (w.tastingTags?.length ?? 0) > 0).length
      break
    case 'journey_wines':
      current = countJourneyWinesInMonth(wines, key)
      break
    case 'new_countries':
      current = countNewInMonth(wines, key, wineOriginCountry)
      break
    case 'styles':
      current = new Set(inMonth().map((w) => w.type)).size
      break
    case 'new_places':
      // The place as written, so a new restaurant or bar counts. The Traveler
      // badge groups places by city or country instead.
      current = countNewInMonth(wines, key, (w) => normalizedText(w.purchasedAt))
      break
    case 'taste_profile':
      current = inMonth().filter((w) => w.tasteSource === 'custom').length
      break
    case 'new_regions':
      current = countNewInMonth(wines, key, (w) => normalizedText(w.region))
      break
    case 'value_rating':
      current = inMonth().filter((w) => (w.ratingValue ?? 0) > 0).length
      break
    case 'aged': {
      const year = refDate.getFullYear()
      current = inMonth().filter(
        (w) => w.vintage != null && w.vintage > 0 && year - w.vintage >= AGED_WINE_YEARS,
      ).length
      break
    }
    case 'sparkling':
      current = inMonth().filter((w) => w.type === 'Sparkling').length
      break
    default:
      current = 0
  }

  return progressFromCount(current, challenge.target)
}

/** XP for each monthly challenge completed. */
export const CHALLENGE_COMPLETE_XP = 30

/**
 * The first month whose challenge was the one in today's list. Months before
 * it had other challenges, so they can't be scored or rewarded with this list.
 */
export const CHALLENGES_SINCE = { year: 2026, month: 11 }

export interface CompletedChallengeMonth {
  /** e.g. "2026-12" */
  month: string
  challenge: MonthlyChallengeDefinition
}

/**
 * Every month, from the start of today's list up to this one, whose challenge
 * the wines complete. Worked out from the wines alone, so it's the same on
 * every device and when a friend views your level.
 */
export function completedChallengeMonths(wines: Wine[], now: Date = new Date()): CompletedChallengeMonth[] {
  const done: CompletedChallengeMonth[] = []
  let y = CHALLENGES_SINCE.year
  let m = CHALLENGES_SINCE.month
  while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth())) {
    const day = new Date(y, m, 15)
    const challenge = challengeForMonth(day)
    if (computeMonthlyChallengeProgress(challenge, wines, day).complete) {
      done.push({ month: monthKey(day), challenge })
    }
    m += 1
    if (m > 11) {
      m = 0
      y += 1
    }
  }
  return done
}

export function buildMonthlyChallengeFriends(
  challenge: MonthlyChallengeDefinition,
  yourWines: Wine[],
  friends: { id: string; name: string; avatarUrl?: string; tried: Wine[] }[],
  refDate: Date = new Date(),
): MonthlyChallengeFriendRow[] {
  const you = computeMonthlyChallengeProgress(challenge, yourWines, refDate)
  const rows: MonthlyChallengeFriendRow[] = [
    {
      id: 'you',
      name: 'You',
      percent: you.percent,
      current: you.current,
      target: you.target,
      complete: you.complete,
      isYou: true,
    },
    ...friends.map((f) => {
      const progress = computeMonthlyChallengeProgress(
        challenge,
        f.tried,
        refDate,
      )
      return {
        id: f.id,
        name: f.name,
        avatarUrl: f.avatarUrl,
        percent: progress.percent,
        current: progress.current,
        target: progress.target,
        complete: progress.complete,
        isYou: false,
      }
    }),
  ]

  rows.sort((a, b) => b.percent - a.percent || b.current - a.current || a.name.localeCompare(b.name))
  return rows
}

/** The goal in a sentence, with this challenge's target. */
export function monthlyChallengeDetailLine(challenge: MonthlyChallengeDefinition): string {
  const n = challenge.target
  const wines = n === 1 ? 'wine' : 'wines'
  switch (challenge.kind) {
    case 'new_varietals':
      return `Try ${n} ${n === 1 ? 'grape' : 'grapes'} you haven't logged before`
    case 'with_friend':
      return n === 1 ? 'Log a wine with a friend tagged on it' : `Log ${n} wines with a friend tagged on them`
    case 'tagged_tasting':
      return `Add tasting tags to ${n} ${wines}`
    case 'journey_wines':
      return `Log ${n} ${wines} toward an open journey`
    case 'new_countries':
      return `Try wines from ${n} ${n === 1 ? 'country' : 'countries'} you haven't logged before`
    case 'styles':
      return `Log ${n} different styles, such as red, white, rosé or sparkling`
    case 'new_places':
      return `Log wines at ${n} ${n === 1 ? 'place' : 'places'} you haven't logged before`
    case 'taste_profile':
      return `Set your own taste profile on ${n} ${wines}`
    case 'new_regions':
      return `Try wines from ${n} ${n === 1 ? 'region' : 'regions'} you haven't logged before`
    case 'value_rating':
      return `Rate the value of ${n} ${wines}`
    case 'aged':
      return n === 1
        ? `Try a wine at least ${AGED_WINE_YEARS} years past its vintage`
        : `Try ${n} wines at least ${AGED_WINE_YEARS} years past their vintage`
    case 'sparkling':
      return `Try ${n} sparkling ${wines}`
    default:
      return challenge.description
  }
}
