import { REGIONS, VARIETALS } from '../scanner'
import { findPhrase, findRegion } from '../textMatch'
import type { Wine } from '../types'
import { wineEnjoyment } from './ranking'
import { sameBottleMatcher } from './sameBottle'
import { formatScoreAverage, formatScoreOutOf } from './scoreScale'
import { canonicalGrape } from './tasteQuiz'

/**
 * "Your friends rated this": what friends thought of a wine being scanned,
 * from their cellars. Three layers, closest first, and only the closest that
 * has anything is shown:
 *
 *  1. wine   — the same wine, any vintage
 *  2. winery — other wines from the same producer
 *  3. style  — the same grape from the same region (the grape alone when the
 *              wine names no region)
 */

export type FriendMatchLevel = 'wine' | 'winery' | 'style'

/** A rated bottle from a friend's cellar. */
export interface FriendWine {
  friendId: string
  friendName: string
  wine: Wine
}

/** What is known about the wine being looked at. */
export interface WineQuery {
  name: string
  winery?: string
  varietal?: string
  region?: string
  /** Other text from a label or menu line, searched for grape and region. */
  extraText?: string
}

export interface FriendRatingEntry {
  friendId: string
  friendName: string
  /** Out of 10: how much they liked it. */
  score: number
  wineName: string
  vintage: number | null
}

export interface FriendRatings {
  level: FriendMatchLevel
  /** The winery, or the style ("Mendoza Malbec", "Malbec"), for the wording. */
  label: string
  entries: FriendRatingEntry[]
  /** Different friends among the entries. */
  friendCount: number
  average: number
}

const STOPWORDS = new Set([
  'the', 'and', 'wine', 'wines', 'winery', 'estate', 'estates', 'vineyard', 'vineyards', 'cellars',
  'bodega', 'bodegas', 'domaine', 'chateau', 'château', 'tenuta', 'cantina', 'weingut', 'reserve',
  'reserva', 'riserva', 'red', 'white', 'rose', 'rosé', 'les', 'las', 'los', 'del', 'della',
  'di', 'de', 'la', 'le', 'du', 'des', 'von', 'van', 'glass', 'bottle', 'nv',
])

/** Lowercase, accents and punctuation removed. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Words that tell wines apart: no filler words, no years, nothing under 3 letters. */
export function significantWords(value: string): string[] {
  return normalizeText(value)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
}

function containsAll(haystack: Set<string>, words: string[]): boolean {
  return words.length > 0 && words.every((w) => haystack.has(w))
}

type Matcher = ReturnType<typeof sameBottleMatcher>

/** Each friend's wine is read once, however many menu lines it is compared with. */
const matchers = new WeakMap<Wine, Matcher>()
/** A friends' list is read once, however many menu lines it is compared with. */
const listMatchers = new WeakMap<readonly FriendWine[], Matcher>()

/** The list's wines a line is. The line is read once, not once for each wine. */
function sameWines(query: WineQuery, friendWines: readonly FriendWine[]): Set<Wine> {
  let match = listMatchers.get(friendWines)
  if (!match) listMatchers.set(friendWines, (match = sameBottleMatcher(friendWines.map((f) => f.wine))))
  return new Set(match({ winery: query.winery ?? '', name: query.name }))
}

/**
 * Same wine, ignoring vintage, by the rule "In your cellar" uses (`sameBottle.ts`). Only the
 * winery and name count: a menu line's other text can hold another wine's words.
 */
export function isSameWine(query: WineQuery, wine: Wine): boolean {
  let match = matchers.get(wine)
  if (!match) matchers.set(wine, (match = sameBottleMatcher([wine])))
  return match({ winery: query.winery ?? '', name: query.name }).length > 0
}

/** Same producer: every word of the friend's winery appears in what we know. */
export function isSameWinery(query: WineQuery, wine: Wine): boolean {
  const wineryWords = significantWords(wine.winery)
  if (wineryWords.length === 0) return false
  const queryWinery = significantWords(query.winery ?? '')
  if (queryWinery.length > 0) {
    // Both known: one has to contain the other ("Catena" and "Catena Zapata").
    return containsAll(new Set(queryWinery), wineryWords) || containsAll(new Set(wineryWords), queryWinery)
  }
  const querySet = new Set(significantWords(`${query.name} ${query.extraText ?? ''}`))
  return containsAll(querySet, wineryWords)
}

function grapeOf(text: string): string | null {
  const hit = findPhrase(text.toLowerCase(), VARIETALS)
  return hit ? canonicalGrape(hit[0]) : null
}

function regionOf(text: string): string | null {
  return findRegion(text.toLowerCase(), REGIONS) ?? null
}

function titleCase(s: string): string {
  return s.replace(/(^|[\s/-])\p{L}/gu, (c) => c.toUpperCase())
}

function summarize(level: FriendMatchLevel, label: string, matches: FriendWine[]): FriendRatings {
  const entries = matches
    .map(({ friendId, friendName, wine }) => ({
      friendId,
      friendName,
      score: wineEnjoyment(wine),
      wineName: wine.name,
      vintage: wine.vintage,
    }))
    .sort((a, b) => b.score - a.score)
  return {
    level,
    label,
    entries,
    friendCount: new Set(entries.map((e) => e.friendId)).size,
    average: entries.reduce((s, e) => s + e.score, 0) / entries.length,
  }
}

/** Closest layer with any friend ratings, or null when there's nothing. */
export function findFriendRatings(query: WineQuery, friendWines: readonly FriendWine[]): FriendRatings | null {
  const rated = friendWines.filter((f) => f.wine.status !== 'wishlist' && wineEnjoyment(f.wine) > 0)
  if (rated.length === 0 || !query.name.trim()) return null

  const matched = sameWines(query, friendWines)
  const same = rated.filter((f) => matched.has(f.wine))
  if (same.length > 0) return summarize('wine', query.name.trim(), same)

  const winery = rated.filter((f) => isSameWinery(query, f.wine))
  if (winery.length > 0) {
    const label = winery[0]!.wine.winery.trim()
    return summarize('winery', label, winery)
  }

  const text = `${query.varietal ?? ''} ${query.name} ${query.extraText ?? ''}`
  const grape = grapeOf(text)
  if (!grape) return null
  const region = regionOf(`${query.region ?? ''} ${query.name} ${query.extraText ?? ''}`)
  // A region the app doesn't know still counts: compare the words instead.
  const regionWords = region ? [] : significantWords(query.region ?? '')
  const style = rated.filter((f) => {
    if (grapeOf(`${f.wine.varietal} ${f.wine.name}`) !== grape) return false
    if (region) return regionOf(`${f.wine.region} ${f.wine.name}`) === region
    if (regionWords.length > 0) return containsAll(new Set(significantWords(f.wine.region)), regionWords)
    return true
  })
  if (style.length === 0) return null
  const regionLabel = region ? titleCase(region) : regionWords.length > 0 ? titleCase(query.region!.trim()) : ''
  const label = regionLabel ? `${regionLabel} ${titleCase(grape)}` : titleCase(grape)
  return summarize('style', label, style)
}

function names(entries: FriendRatingEntry[], max = 2): string {
  const unique = [...new Map(entries.map((e) => [e.friendId, e.friendName])).values()]
  if (unique.length <= max) return unique.join(' and ')
  return `${unique.slice(0, max).join(', ')} and ${unique.length - max} more`
}

/** One line, saying plainly how close the match is. */
export function friendRatingsLine(r: FriendRatings): string {
  const one = r.entries.length === 1 ? r.entries[0]! : null

  if (r.level === 'wine') {
    if (one) {
      const year = one.vintage ? ` (the ${one.vintage})` : ''
      return `${one.friendName} rated this ${formatScoreOutOf(one.score)}${year}`
    }
    if (r.friendCount <= 3) {
      const byFriend = new Map<string, FriendRatingEntry>()
      for (const e of r.entries) if (!byFriend.has(e.friendId)) byFriend.set(e.friendId, e)
      return [...byFriend.values()].map((e) => `${e.friendName} ${formatScoreOutOf(e.score)}`).join(', ')
    }
    return `${r.friendCount} friends rated this, average ${formatScoreAverage(r.average)}`
  }

  if (r.level === 'winery') {
    if (one) return `${one.friendName} rated a ${r.label} wine ${formatScoreOutOf(one.score)}`
    if (r.friendCount === 1) {
      return `${r.entries[0]!.friendName} has rated ${r.entries.length} ${r.label} wines, average ${formatScoreAverage(r.average)}`
    }
    return `${names(r.entries)} have rated ${r.label} wines, average ${formatScoreAverage(r.average)}`
  }

  if (one) return `${one.friendName} rated a ${r.label} ${formatScoreOutOf(one.score)}`
  if (r.friendCount === 1) {
    return `${r.entries[0]!.friendName} has rated ${r.entries.length} ${r.label}s, average ${formatScoreAverage(r.average)}`
  }
  return `${r.friendCount} friends have rated ${r.label}, average ${formatScoreAverage(r.average)}`
}

/** Short heading for the layer, shown before the line. */
export function friendMatchLabel(level: FriendMatchLevel): string {
  return level === 'wine' ? 'Friends' : level === 'winery' ? 'Same winery' : 'Same style'
}
