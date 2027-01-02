import { compositeScore, wineEnjoyment } from './ranking'
import { CLAIM_MIN } from './insightGroups'
import { shownAverage } from './scoreScale'
import { PLOT_MIN_IN_BAND, SAME_WITHIN, gapBetween } from './valueInsights'
import { resolveWinePrices } from './winePrice'
import type { RankingPreference, Wine } from '../types'

/** Bottle-price bands. The top band is open-ended. Glass prices stay out of these. */
const BOTTLE_BANDS: { label: string; min: number; max: number }[] = [
  { label: 'Under $15', min: 0, max: 15 },
  { label: '$15–25', min: 15, max: 25 },
  { label: '$25–40', min: 25, max: 40 },
  { label: '$40–75', min: 40, max: 75 },
  { label: '$75+', min: 75, max: Number.POSITIVE_INFINITY },
]

export interface BottlePriceBand {
  label: string
  count: number
  /** Mean enjoyment, as shown. Null when the band has no rated bottles. */
  avg: number | null
  /** The wines behind the average. */
  wines: PricedBottle[]
  /** Bottles in the range with no score: not counted above. */
  unscored: number
}

export interface PricedBottle {
  id: string
  price: number
  enjoyment: number
}

/** Wines a price range needs before it can be, or be compared with, the sweet spot. */
export const SWEET_SPOT_MIN_IN_BAND = 3
/** How far under the best range the sweet spot may average. */
export const SWEET_SPOT_WITHIN = 0.5

/** Wines with a bottle price. Enjoyment is 0 while one has no score. */
function pricedBottles(wines: Wine[]): PricedBottle[] {
  return wines.flatMap((wine) => {
    const price = resolveWinePrices(wine).bottlePrice
    return price == null ? [] : [{ id: wine.id, price, enjoyment: wineEnjoyment(wine) }]
  })
}

/** Every bottle-price band, including ones with a single bottle or none. */
export function bottlePriceBands(wines: Wine[]): BottlePriceBand[] {
  const priced = pricedBottles(wines)
  return BOTTLE_BANDS.map((band) => {
    const all = priced.filter((wine) => wine.price >= band.min && wine.price < band.max)
    const inBand = all.filter((wine) => wine.enjoyment > 0)
    const unscored = all.length - inBand.length
    if (inBand.length === 0) return { label: band.label, count: 0, avg: null, wines: [], unscored }
    const mean = inBand.reduce((sum, wine) => sum + wine.enjoyment, 0) / inBand.length
    return {
      label: band.label,
      count: inBand.length,
      avg: shownAverage(mean),
      wines: inBand,
      unscored,
    }
  })
}

type RatedBand = BottlePriceBand & { avg: number }

/** Ranges with an average of their own: one wine is not an average. */
export const plottedBands = (bands: BottlePriceBand[]) =>
  bands.filter((band): band is RatedBand => band.avg != null && band.count >= PLOT_MIN_IN_BAND)

/**
 * The cheapest price range that scores within half a point of the best one:
 * where paying more stops adding much. Null when too few ranges have enough
 * wines to compare, when only the priciest range qualifies, which would just
 * say "spend more", or when a range with a wine or two scores higher still.
 */
export function bottleSweetSpot(bands: BottlePriceBand[]): { band: RatedBand; best: RatedBand } | null {
  const compared = bands.filter(
    (band): band is RatedBand => band.avg != null && band.count >= SWEET_SPOT_MIN_IN_BAND,
  )
  if (compared.length < 2) return null
  // Cheapest first, so a tie for best goes to the cheaper range.
  const best = compared.reduce((top, band) => (band.avg > top.avg ? band : top))
  if (bands.some((band) => band.avg != null && band.avg > best.avg)) return null
  const band = compared.find((row) => best.avg - row.avg <= SWEET_SPOT_WITHIN + 1e-9)!
  return band === compared[compared.length - 1] ? null : { band, best }
}

const TYPE_PLURALS: Record<string, string> = { Red: 'reds', White: 'whites', Rosé: 'rosés' }
export const typePlural = (type: string) => TYPE_PLURALS[type] ?? `${type.toLowerCase()} wines`

interface RatedType {
  label: string
  rated: number
  avg: number
}

/** Types with enough scored wines to compare, and those within a whisker of the best. */
function topTypes(byType: RatedType[]): RatedType[] {
  const types = byType
    .filter((row) => row.rated >= CLAIM_MIN)
    .map((row) => ({ ...row, avg: shownAverage(row.avg) }))
    .sort((a, b) => b.avg - a.avg || b.rated - a.rated || a.label.localeCompare(b.label))
  if (types.length < 2) return []
  return types.filter((row) => gapBetween(types[0]!.avg, row.avg) < SAME_WITHIN)
}

/**
 * The one type that scores best. Null until two types have enough scored
 * wines, while two are about the same, or while a type with fewer wines
 * averages higher, level or within 0.3 below.
 */
export function bestType(byType: RatedType[]): RatedType | null {
  const top = topTypes(byType)
  if (top.length !== 1) return null
  const close = (row: RatedType) =>
    row.rated > 0 && row.rated < CLAIM_MIN && gapBetween(top[0]!.avg, shownAverage(row.avg)) < SAME_WITHIN
  return byType.some(close) ? null : top[0]!
}

/** "You like reds best", or which are about the same. Null when there is nothing to say. */
export function likedTypes(byType: RatedType[]): string | null {
  const best = bestType(byType)
  if (best) return `You like ${typePlural(best.label)} best`
  const top = topTypes(byType)
  if (top.length < 2) return null
  if (top.length > 2) return 'You like several types about the same'
  return `You like ${typePlural(top[0]!.label)} and ${typePlural(top[1]!.label)} alike`
}

export interface ScoreSpread {
  /** Wines on each whole score, 1 to 10. */
  counts: number[]
  rated: number
  /** The whole scores given most often: more than one when they tie. */
  peaks: number[]
}

export function scoreSpread(wines: Wine[], rankingPreference: RankingPreference): ScoreSpread {
  const counts = Array.from({ length: 10 }, () => 0)
  let rated = 0
  for (const wine of wines) {
    const score = compositeScore(wine, rankingPreference)
    if (score <= 0) continue
    rated += 1
    // A score under 0.5 still belongs to the lowest column.
    counts[wholeScore(score) - 1]! += 1
  }
  const most = Math.max(...counts)
  const peaks = most === 0 ? [] : counts.flatMap((count, index) => (count === most ? [index + 1] : []))
  return { counts, rated, peaks }
}

export interface ScoreColumn {
  /** The whole scores it holds: one, except a first column of low scores. */
  from: number
  to: number
  count: number
}

/** "8", or "1–4" for the column that low scores share. */
export const columnLabel = ({ from, to }: ScoreColumn) => (from === to ? String(to) : `${from}–${to}`)

/** Columns that fit side by side on the smallest phone with 44px each to tap. */
const COLUMNS_MAX = 7
/** A cellar of high scores still starts here, so the columns keep their shape. */
const COLUMNS_FROM = 6

/** The columns from the lowest score given up to 10. When that is too many, the lowest ones share the first. */
export function scoreColumns(spread: ScoreSpread): ScoreColumn[] {
  const lowest = spread.counts.findIndex((count) => count > 0) + 1
  const from = Math.min(COLUMNS_FROM, Math.max(lowest, 1))
  const first = Math.max(from, 10 - COLUMNS_MAX + 1)
  const columns: ScoreColumn[] = []
  for (let score = first; score <= 10; score += 1) columns.push({ from: score, to: score, count: spread.counts[score - 1]! })
  if (from < first) {
    columns[0] = { from: 1, to: first, count: spread.counts.slice(0, first).reduce((sum, count) => sum + count, 0) }
  }
  return columns
}

/**
 * The scores a headline may name: one or two, from five scored wines up with
 * three on the score. None while the shared low column stands as tall, which would argue with it.
 */
export function namedPeaks(spread: ScoreSpread): number[] {
  const most = Math.max(...spread.counts)
  if (spread.rated < 5 || most < CLAIM_MIN || spread.peaks.length > 2) return []
  const shared = scoreColumns(spread).find((column) => column.from !== column.to)
  return shared && shared.count >= most ? [] : spread.peaks
}

/** The whole score a wine is counted under. */
export const wholeScore = (score: number) => Math.max(1, Math.round(score))
