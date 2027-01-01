import type { RankingPreference, Wine, WineType } from '../types'
import type { ActivityEvent } from './activityFeed'
import { compareByRank, compositeScore } from './ranking'
import { scoreBand } from './cellarBands'
import { hasOwnWord } from './sameBottle'
import { formatScore, snapScore } from './scoreScale'
import { identityText, isInCellar } from './winePours'
import { isWishlist, triedWines } from './wishlist'
import { isIdentifyingWord, readPieces, realGrapes, sumUp, tellingWords, unknownPlaces, wineWords, withoutFiller } from './wineWords'

/**
 * What Social says about two people and one bottle: whose score is whose, how far
 * apart they are, and where a bottle stands in the cellar it came from.
 */

/** Often sold without a year, so there a missing one says something. */
const YEARLESS: readonly WineType[] = ['Sparkling', 'Fortified']

/** The same year. Left out of any other wine, it isn't known, and says nothing. */
export const sameVintage = (a: Pick<Wine, 'vintage' | 'type'>, b: Pick<Wine, 'vintage' | 'type'>) =>
  a.vintage != null || b.vintage != null ? a.vintage === b.vintage : a.type === b.type && YEARLESS.includes(a.type)

/** What people type in the winery box when they don't know it. */
const NO_MAKER = new Set(['unknown', 'none', 'na'])

/** Names a producer: not blank, not "House", and not only a grape or a place ("Napa Valley"). */
function namesMaker(winery: string): boolean {
  const all = wineWords(winery)
  const telling = withoutFiller(all)
  const pieces = readPieces(telling, [], true)
  if (pieces.some((piece) => piece.kind === 'rest' && isIdentifyingWord(piece.id) && !NO_MAKER.has(piece.id))) return true
  // "Château Margaux" is a producer, "Margaux" a place.
  return all.length > telling.length && pieces.some((piece) => piece.kind === 'region')
}

interface Told {
  maker: boolean
  /** The name has a word of its own beside its maker's: "Tignanello", not "Cabernet Sauvignon" or "Reserve". */
  ownName: boolean
  places: Set<string>
  grapes: string[]
}

const told = new WeakMap<Wine, Told>()

/** Legal classes written after a place: "Barolo DOCG" is Barolo. */
const CLASSES = new Set(['aoc', 'aop', 'ava', 'do', 'doc', 'doca', 'docg', 'igt'])

/** A saved region's places the lists don't know. "Napa Valley California" isn't one more: every word of it is known. */
const morePlaces = (region: string) =>
  unknownPlaces(region).filter((place) => readPieces(place.split(' ')).some((piece) => piece.kind === 'rest' && !CLASSES.has(piece.id)))

/** What a wine's own fields say about which bottle it is, read once. */
function tell(wine: Wine): Told {
  let known = told.get(wine)
  if (!known) {
    const winery = wine.winery ?? ''
    const region = wine.region ?? ''
    const words = tellingWords(wine.name)
    const name = sumUp(readPieces(words, unknownPlaces(region)))
    const makers = tellingWords(winery)
    known = {
      maker: namesMaker(winery),
      ownName: hasOwnWord(name.rest.filter((word) => !makers.includes(word)), words),
      places: new Set([...name.regions, ...sumUp(readPieces(tellingWords(region))).regions, ...morePlaces(region)]),
      grapes: [...new Set([...realGrapes(name), ...realGrapes(sumUp(readPieces(tellingWords(wine.varietal ?? ''))))])],
    }
    told.set(wine, known)
  }
  return known
}

const shareOne = <T,>(a: Iterable<T>, b: Iterable<T>) => {
  const others = new Set(b)
  return [...a].some((each) => others.has(each))
}

const samePlaces = (a: Set<string>, b: Set<string>) => a.size > 0 && a.size === b.size && [...a].every((place) => b.has(place))

/** The name and winery as compared. What differs here is never one bottle. */
const nameKey = (wine: Wine) => `${identityText(wine.name)}|${identityText(wine.winery ?? '')}`

/**
 * One bottle, for two wines of the same name and winery. Setting two people's scores side by
 * side says more than "In your cellar" or a menu match (`sameBottle.ts`) does, so this asks for
 * more: when it can't be told, the answer is no.
 */
function isOneBottle(a: Wine, b: Wine): boolean {
  if (a.type !== b.type || !sameVintage(a, b)) return false
  const [one, other] = [tell(a), tell(b)]
  if (!one.maker || !other.maker) return false
  if (one.grapes.length > 0 && other.grapes.length > 0 && !shareOne(one.grapes, other.grapes)) return false
  // One maker can sell a "Cabernet Sauvignon" from each of two valleys: then the places have to be the same, all of
  // them. "Russian River Valley, Sonoma" isn't "Dry Creek Valley, Sonoma", and "Sonoma" alone could be either.
  return one.ownName || samePlaces(one.places, other.places)
}

/**
 * Whether Social says "In your cellar" about a friend's wine. A year missing on either side isn't
 * known to be the same one, and "Pinot Noir Reserve" with no winery isn't known to be any one wine.
 */
export function inYourCellar(yourWines: readonly Wine[], wine: Wine): boolean {
  const { maker, ownName } = tell(wine)
  return (maker || ownName) && isInCellar(yourWines.filter((mine) => sameVintage(mine, wine)), wine)
}

/** Tried and scored, the latest first. The score is as shown, so a distance is the one people see. */
function scored(wines: readonly Wine[], preference: RankingPreference): { wine: Wine; score: number }[] {
  return triedWines([...wines])
    .map((wine) => ({ wine, score: snapScore(compositeScore(wine, preference)) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => (b.wine.addedAt ?? 0) - (a.wine.addedAt ?? 0))
}

/** Looks up a person's score for a bottle. Logged twice, the latest one counts. */
export type ScoreFor = (wine: Wine) => number | undefined

export function scoreFinder(wines: readonly Wine[], preference: RankingPreference): ScoreFor {
  const byName = new Map<string, { wine: Wine; score: number }[]>()
  for (const entry of scored(wines, preference)) {
    const key = nameKey(entry.wine)
    const same = byName.get(key)
    if (same) same.push(entry)
    else byName.set(key, [entry])
  }
  return (wine) => byName.get(nameKey(wine))?.find((mine) => isOneBottle(mine.wine, wine))?.score
}

export interface SharedScore {
  wine: Wine
  theirs: number
  yours: number
  gap: number
}

/** Bottles both people scored, furthest apart first. */
export function sharedScores(theirWines: readonly Wine[], yourScore: ScoreFor, preference: RankingPreference): SharedScore[] {
  const shared: SharedScore[] = []
  for (const { wine, score } of scored(theirWines, preference)) {
    const yours = yourScore(wine)
    if (yours == null || shared.some((other) => nameKey(other.wine) === nameKey(wine) && isOneBottle(other.wine, wine))) continue
    shared.push({ wine, theirs: score, yours, gap: Math.abs(score - yours) })
  }
  return shared.sort((a, b) => b.gap - a.gap || b.theirs - a.theirs)
}

/** "3 wines you both rated". */
export const bothRated = (count: number) => `${count} ${count === 1 ? 'wine' : 'wines'} you both rated`

export const bottleTitle = (wine: Pick<Wine, 'name' | 'vintage'>) => [wine.name, wine.vintage].filter(Boolean).join(' ')

/** From a whole point apart, two scores disagree: worth naming, and never folded away. */
export const DISAGREES = 1

/** The finding over the shared bottles, in words the numbers under it bear out. `named`: what to call the only one, when it isn't its name. */
export function sharedFinding(shared: readonly SharedScore[], named?: string): string {
  const [first, second] = shared
  if (!first) return ''
  if (first.gap === 0) return shared.length === 1 ? 'You gave it the same score' : 'You gave the same score every time'
  if (shared.length === 1) return `${formatScore(first.gap)} apart on ${named ?? bottleTitle(first.wine)}`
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

/** "No. 2 of 11 in their cellar", or nothing for a very small one. */
export function placeLabel(place: Place | undefined): string | null {
  return place && place.of >= MIN_FOR_PLACE ? `No. ${place.rank} of ${place.of} in their cellar` : null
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

/**
 * Decanti's own line in the note of a saved wine (`friendWineToWishlist`), with any brackets
 * around it and the mark after it. It is taken out of a friend's note, and nothing else is.
 * Every repeat has a limit, so the time it takes grows only with the length of the note.
 */
const LINE = String.raw`Saved from .{1,200}?['’]s cellar`
const SAVED_FROM = new RegExp(String.raw`[ \t]{0,3}(?:\(\s{0,3}${LINE}\.?\s{0,3}\)|\[\s{0,3}${LINE}\.?\s{0,3}\]|${LINE})([ \t]{0,3}(?:[.!?,;:–—]|-(?!\d)))?`, 'g')

/** Without the spaces and marks left at either end. A minus before a number stays: it is theirs. */
function tidyEnds(text: string): string {
  let end = text.length
  while (end > 0 && /[\s,;:–—-]/.test(text[end - 1]!)) end--
  return text.slice(0, end).replace(/^(?:[\s.,;:–—]|-(?!\d))+/, '')
}

/** A note without that line, which isn't the person's own words. */
function withoutSavedFrom(note: string): string {
  if (!note.includes('Saved from ')) return note
  return note
    .split(/\r?\n/)
    .flatMap((line) => {
      // The mark after it stays only when their words run up to the line with none of their own.
      const rest = line.replace(SAVED_FROM, (_, mark: string | undefined, at: number) =>
        /^$|[.!?,;:–—([-]/.test(line.slice(0, at).trimEnd().slice(-1)) ? ' ' : (mark ?? ''),
      )
      if (rest === line) return [line]
      const words = tidyEnds(rest.replace(/\s{2,}/g, ' '))
      return words ? [words] : []
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Somebody else's wine as Social shows it: the note is their own words only. */
export function asShown(wine: Wine): Wine {
  const notes = withoutSavedFrom(wine.notes ?? '')
  return notes === (wine.notes ?? '') ? wine : { ...wine, notes }
}

/** What they wrote about a wine they tried. */
export function ownWords(wine: Pick<Wine, 'notes' | 'status'>): string {
  return isWishlist(wine) ? '' : withoutSavedFrom(wine.notes ?? '').trim()
}
