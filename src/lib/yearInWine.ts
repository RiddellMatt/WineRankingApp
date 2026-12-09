import { STORAGE_PREFIX } from '../brand'
import { VARIETALS } from '../scanner'
import { hasTaste, lookupTaste } from '../tasteData'
import { findPhrase } from '../textMatch'
import { TASTE_AXES, type RankingPreference, type TasteProfile, type Wine, type WineType } from '../types'
import { compositeScore } from './ranking'
import { canonicalGrape, tasteSummary, type TastePrior } from './tasteQuiz'
import { countBy, parseDrinkLocation, wineOriginCountry, type CountEntry } from './wineGeo'
import { normalizePours } from './winePours'

/**
 * "Your year in wine": a recap of one calendar year of tastings, shown as a
 * few slides and a share card. Free for everyone. Everything here is worked
 * out from the cellar on the phone; nothing new is stored on the server.
 */

/** Fewer tastings than this and there isn't a year worth recapping. */
export const YEAR_RECAP_MIN_TASTINGS = 3

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export interface RankedWine {
  wine: Wine
  score: number
}

export interface YearInWine {
  year: number
  /** Every tasting in the year: first tries and later pours of the same bottle. */
  tastings: number
  /** Different wines tasted in the year. */
  wines: number
  /** Wines tasted for the first time in the year. */
  newWines: number
  averageScore: number | null
  /** Best first, up to three. */
  topWines: RankedWine[]
  topGrape: CountEntry | null
  grapes: number
  /** Grapes tasted for the first time in the year, as they'd be written. */
  newGrapes: string[]
  topType: CountEntry | null
  countries: CountEntry[]
  places: CountEntry[]
  topFriend: { id: string; name: string; count: number } | null
  /** A well-rated bottle at the lowest price. */
  bestFind: { wine: Wine; score: number; price: number } | null
  busiestMonth: { month: number; label: string; count: number } | null
  /** e.g. "Bold, dry reds with structure", from the wines they rated highest. */
  tasteLine: string | null
}

function yearOf(day: string | null | undefined): number | null {
  if (!day) return null
  const match = /^(\d{4})-(\d{2})-\d{2}/.exec(day)
  return match ? Number(match[1]) : null
}

function monthOf(day: string): number {
  return Number(day.slice(5, 7)) - 1
}

function localDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Days this bottle was tasted. The first tasting falls back to the day it was
 * logged; later pours without a date are left out, as there's no telling when.
 */
export function tastingDays(wine: Wine): string[] {
  if (wine.status === 'wishlist') return []
  const first = wine.triedOn || localDay(wine.addedAt)
  const later = normalizePours(wine.pours)
    .map((p) => p.triedOn)
    .filter((d): d is string => Boolean(d))
  return [first, ...later]
}

function titleCase(s: string): string {
  return s.replace(/(^|[\s/-])\p{L}/gu, (c) => c.toUpperCase())
}

function grapeOf(wine: Wine): string | null {
  const hit = findPhrase(`${wine.varietal} ${wine.name}`.toLowerCase(), VARIETALS)
  if (hit) return canonicalGrape(hit[0])
  const own = wine.varietal.trim().toLowerCase()
  return own ? canonicalGrape(own) : null
}

function priceOf(wine: Wine): number | null {
  const price = wine.bottlePrice ?? wine.price ?? wine.glassPrice ?? null
  return price != null && price > 0 ? price : null
}

/** The taste of the wines they liked most this year, as a one-liner. */
function yearTasteLine(rated: RankedWine[]): string | null {
  if (rated.length < YEAR_RECAP_MIN_TASTINGS) return null
  const average = rated.reduce((s, r) => s + r.score, 0) / rated.length
  const liked = rated.filter((r) => r.score >= average)

  const sums: Partial<Record<keyof TasteProfile, { total: number; weight: number }>> = {}
  for (const { wine, score } of liked) {
    const taste = hasTaste(wine.taste) ? wine.taste : lookupTaste(wine.varietal, wine.name, wine.type).taste
    for (const { key } of TASTE_AXES) {
      const value = taste[key]
      if (value == null) continue
      const entry = (sums[key] ??= { total: 0, weight: 0 })
      entry.total += value * score
      entry.weight += score
    }
  }
  const target: TasteProfile = {}
  for (const { key } of TASTE_AXES) {
    const entry = sums[key]
    if (entry && entry.weight > 0) target[key] = Math.round(entry.total / entry.weight)
  }
  // Fizz only reads as a preference when bubbles were a real share.
  const sparklingShare = liked.filter((r) => r.wine.type === 'Sparkling').length / liked.length
  if (sparklingShare < 0.3) delete target.fizz

  const types: Partial<Record<WineType, number>> = {}
  for (const { label, count } of countBy(liked, (r) => r.wine.type)) {
    if (count / liked.length >= 0.3) types[label as WineType] = 7.5
  }

  const prior: TastePrior = {
    version: 1,
    target,
    types,
    grapes: {},
    adventure: 0.5,
    answers: {},
    completedAt: 0,
  }
  return tasteSummary(prior)
}

/** Recap of one year from the cellar. */
export function buildYearInWine(
  cellar: readonly Wine[],
  year: number,
  pref: RankingPreference,
  friendNameById: ReadonlyMap<string, string> = new Map(),
): YearInWine {
  const tried = cellar.filter((w) => w.status !== 'wishlist')

  const inYear: Wine[] = []
  const monthCounts = new Array<number>(12).fill(0)
  let tastings = 0
  let newWines = 0
  const grapesBefore = new Set<string>()

  for (const wine of tried) {
    const days = tastingDays(wine)
    const thisYear = days.filter((d) => yearOf(d) === year)
    const firstYear = yearOf(days[0])
    const grape = grapeOf(wine)
    if (grape && firstYear != null && firstYear < year) grapesBefore.add(grape)
    if (thisYear.length === 0) continue
    inYear.push(wine)
    tastings += thisYear.length
    if (firstYear === year) newWines++
    for (const day of thisYear) monthCounts[monthOf(day)]++
  }

  const rated: RankedWine[] = inYear
    .map((wine) => ({ wine, score: compositeScore(wine, pref) }))
    .filter((r) => r.score > 0)
  const ranked = [...rated].sort((a, b) => b.score - a.score || b.wine.addedAt - a.wine.addedAt)

  const grapeCounts = countBy(inYear, grapeOf)
  const newGrapes = grapeCounts
    .map((g) => g.label)
    .filter((g) => !grapesBefore.has(g))
    .map(titleCase)

  const friendCounts = countBy(
    inYear.flatMap((w) => w.withFriendIds ?? []),
    (id) => (friendNameById.has(id) ? id : null),
  )
  const topFriendEntry = friendCounts[0]

  let bestFind: YearInWine['bestFind'] = null
  if (ranked.length > 0) {
    const average = ranked.reduce((s, r) => s + r.score, 0) / ranked.length
    const bar = Math.max(7, average)
    for (const { wine, score } of ranked) {
      const price = priceOf(wine)
      if (price == null || score < bar) continue
      if (!bestFind || price < bestFind.price || (price === bestFind.price && score > bestFind.score)) {
        bestFind = { wine, score, price }
      }
    }
  }

  let busiestMonth: YearInWine['busiestMonth'] = null
  monthCounts.forEach((count, month) => {
    if (count > 0 && (!busiestMonth || count > busiestMonth.count)) {
      busiestMonth = { month, label: MONTHS[month]!, count }
    }
  })

  return {
    year,
    tastings,
    wines: inYear.length,
    newWines,
    averageScore: rated.length > 0 ? rated.reduce((s, r) => s + r.score, 0) / rated.length : null,
    topWines: ranked.slice(0, 3),
    topGrape: grapeCounts[0] ? { label: titleCase(grapeCounts[0].label), count: grapeCounts[0].count } : null,
    grapes: grapeCounts.length,
    newGrapes,
    topType: countBy(inYear, (w) => w.type)[0] ?? null,
    countries: countBy(inYear, wineOriginCountry),
    places: countBy(inYear, (w) => parseDrinkLocation(w.purchasedAt)),
    topFriend: topFriendEntry
      ? { id: topFriendEntry.label, name: friendNameById.get(topFriendEntry.label)!, count: topFriendEntry.count }
      : null,
    bestFind,
    busiestMonth,
    tasteLine: yearTasteLine(rated),
  }
}

/**
 * Which year to recap today. Until mid-January the year just finished is the
 * one people want; after that, the year so far.
 */
export function recapYearFor(now: Date = new Date()): number {
  const year = now.getFullYear()
  return now.getMonth() === 0 && now.getDate() <= 15 ? year - 1 : year
}

/** The recap season, when the cellar shows a banner for it: December 1 to January 15. */
export function isRecapSeason(now: Date = new Date()): boolean {
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 15)
}

/** True while the year being recapped is still going. */
export function isYearSoFar(year: number, now: Date = new Date()): boolean {
  return year === now.getFullYear() && now.getMonth() < 11
}

export function hasYearToRecap(recap: YearInWine): boolean {
  return recap.tastings >= YEAR_RECAP_MIN_TASTINGS
}

function bannerKey(year: number): string {
  return `${STORAGE_PREFIX}.year-recap-banner.v1.${year}`
}

export function isRecapBannerDismissed(year: number): boolean {
  try {
    return localStorage.getItem(bannerKey(year)) === '1'
  } catch {
    return false
  }
}

export function dismissRecapBanner(year: number): void {
  try {
    localStorage.setItem(bannerKey(year), '1')
  } catch {
    // Storage blocked: the banner may show again next launch.
  }
}

/** The caption shared with the card. */
export function yearRecapCaption(recap: YearInWine): string {
  const parts = [`${recap.tastings} ${recap.tastings === 1 ? 'tasting' : 'tastings'}`]
  if (recap.countries.length > 1) parts.push(`${recap.countries.length} countries`)
  if (recap.topWines[0]) parts.push(`favorite: ${recap.topWines[0].wine.name}`)
  return `My ${recap.year} in wine on Decanti: ${parts.join(', ')}.`
}
