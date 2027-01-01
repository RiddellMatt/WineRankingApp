import type { RankingPreference, Wine } from '../types'
import type { ActivityEvent } from './activityFeed'
import { compareByRank, compositeScore } from './ranking'
import { scoreBand } from './cellarBands'
import { formatScore, snapScore } from './scoreScale'
import { isWishlist, triedWines, wishlistIdentityKey } from './wishlist'
import { isGrapeOrRegionOnly } from './wineWords'

/**
 * What Social says about two people and one bottle: whose score is whose, how far
 * apart they are, and where a bottle stands in the cellar it came from.
 */

type Bottle = Pick<Wine, 'name' | 'winery' | 'vintage'>

/** "Rosé" with no producer is a kind of wine, not a bottle two people can share. */
const isOneBottle = (wine: Bottle) => Boolean(wine.winery?.trim()) || !isGrapeOrRegionOnly(wine.name)

/** A person's scores by bottle. Logged twice, the latest one counts. */
export function scoresByBottle(wines: readonly Wine[], preference: RankingPreference): Map<string, number> {
  const scores = new Map<string, number>()
  for (const wine of [...triedWines([...wines])].sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0))) {
    // As shown, so the distance between two is the one people see.
    const score = snapScore(compositeScore(wine, preference))
    if (score > 0 && isOneBottle(wine)) scores.set(wishlistIdentityKey(wine), score)
  }
  return scores
}

export interface SharedScore {
  wine: Wine
  theirs: number
  yours: number
  gap: number
}

/** Bottles both people scored, furthest apart first. */
export function sharedScores(
  theirWines: readonly Wine[],
  yourWines: readonly Wine[],
  preference: RankingPreference,
): SharedScore[] {
  const yours = scoresByBottle(yourWines, preference)
  const theirs = scoresByBottle(theirWines, preference)
  const seen = new Set<string>()
  return [...theirWines]
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
    .flatMap((wine) => {
      const key = wishlistIdentityKey(wine)
      const [their, your] = [theirs.get(key), yours.get(key)]
      if (isWishlist(wine) || their == null || your == null || seen.has(key)) return []
      seen.add(key)
      return [{ wine, theirs: their, yours: your, gap: Math.abs(their - your) }]
    })
    .sort((a, b) => b.gap - a.gap || b.theirs - a.theirs)
}

/** "3 wines you both rated". */
export const bothRated = (count: number) => `${count} ${count === 1 ? 'wine' : 'wines'} you both rated`

export const bottleTitle = (wine: Pick<Wine, 'name' | 'vintage'>) => [wine.name, wine.vintage].filter(Boolean).join(' ')

/** From a whole point apart, two scores disagree: worth naming, and never folded away. */
export const DISAGREES = 1

/** The finding over the shared bottles, in words the numbers under it bear out. */
export function sharedFinding(shared: readonly SharedScore[]): string {
  const [first, second] = shared
  if (!first) return ''
  if (first.gap === 0) return shared.length === 1 ? 'You gave it the same score' : 'You gave the same score every time'
  if (shared.length === 1) return `${formatScore(first.gap)} apart on ${bottleTitle(first.wine)}`
  if (first.gap < DISAGREES) return `Never more than ${formatScore(first.gap)} apart`
  return second!.gap === first.gap ? `As much as ${formatScore(first.gap)} apart` : `You differ most on ${bottleTitle(first.wine)}`
}

export interface Place {
  rank: number
  of: number
}

/** Each scored bottle's place in its cellar, as the cellar itself numbers them. */
export function placesInCellar(wines: readonly Wine[], preference: RankingPreference): Map<string, Place> {
  const rated = triedWines([...wines])
    .filter((wine) => compositeScore(wine, preference) > 0)
    .sort((a, b) => compareByRank(a, b, preference))
  return new Map(rated.map((wine, index) => [wine.id, { rank: index + 1, of: rated.length }]))
}

/** Fewer than this and a place says nothing. */
const MIN_FOR_PLACE = 5

/** "No. 2 of 11", or nothing for a very small cellar. */
export function placeLabel(place: Place | undefined): string | null {
  return place && place.of >= MIN_FOR_PLACE ? `No. ${place.rank} of ${place.of}` : null
}

/** Always 's, as in the page title. */
export const possessive = (name: string) => `${name}'s`

export interface ScoreGroup {
  label: string
  wines: Wine[]
}

/** Fewer than this, and headings would be most of the list. */
const MIN_FOR_HEADINGS = 5

/** Best first, under the Cellar's own score headings. A short list goes under one. */
export function groupByScore(wines: readonly Wine[], preference: RankingPreference): ScoreGroup[] {
  const groups: ScoreGroup[] = []
  const short = wines.some((wine) => compositeScore(wine, preference) > 0) ? 'More wines' : 'Not rated yet'
  for (const wine of [...wines].sort((a, b) => compareByRank(a, b, preference))) {
    const label = wines.length < MIN_FOR_HEADINGS ? short : scoreBand(compositeScore(wine, preference))
    const last = groups[groups.length - 1]
    if (last?.label === label) last.wines.push(wine)
    else groups.push({ label, wines: [wine] })
  }
  return groups
}

/** Posts one friend made in a row, so eight wines from one person don't push everyone else away. */
export interface PostRun {
  id: string
  events: ActivityEvent[]
  /** Behind "Show 5 more", until it is opened. */
  folded: ReadonlySet<ActivityEvent>
}

const RUN_SHOWN = 3

/** `keep` names the posts that always show, such as a wine the two of you disagree on. */
export function foldRuns(events: readonly ActivityEvent[], keep: (event: ActivityEvent) => boolean = () => false): PostRun[] {
  const runs: ActivityEvent[][] = []
  for (const event of events) {
    const last = runs[runs.length - 1]
    if (last?.[0]?.actor.id === event.actor.id) last.push(event)
    else runs.push([event])
  }
  return runs.map((run) => {
    const rest = run.slice(RUN_SHOWN).filter((event) => !keep(event))
    // A button for one post saves nothing. Named by its oldest post: a new one on top doesn't close a run that was opened.
    return { id: run[run.length - 1]!.id, events: run, folded: new Set(rest.length > 1 ? rest : []) }
  })
}

/** What they wrote about it. The line Decanti adds to a wine saved from a friend isn't their words. */
export function ownWords(wine: Pick<Wine, 'notes' | 'status'>): string {
  const note = wine.notes?.trim() ?? ''
  return isWishlist(wine) || /^Saved from .+'s cellar$/.test(note) ? '' : note
}
