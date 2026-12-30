import { compositeScore, isWineFavorite, wineEnjoyment } from './ranking'
import { timesTried } from './winePours'
import { shownAverage } from './scoreScale'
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
  /** The wines behind the average, for the chart. */
  wines: PricedBottle[]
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

function pricedBottles(wines: Wine[]): PricedBottle[] {
  return wines.flatMap((wine) => {
    const price = resolveWinePrices(wine).bottlePrice
    const enjoyment = wineEnjoyment(wine)
    if (price == null || enjoyment <= 0) return []
    return [{ id: wine.id, price, enjoyment }]
  })
}

/** Every bottle-price band, including ones with a single bottle or none. */
export function bottlePriceBands(wines: Wine[]): BottlePriceBand[] {
  const priced = pricedBottles(wines)
  return BOTTLE_BANDS.map((band) => {
    const inBand = priced.filter((wine) => wine.price >= band.min && wine.price < band.max)
    if (inBand.length === 0) return { label: band.label, count: 0, avg: null, wines: [] }
    const mean = inBand.reduce((sum, wine) => sum + wine.enjoyment, 0) / inBand.length
    return {
      label: band.label,
      count: inBand.length,
      avg: shownAverage(mean),
      wines: inBand,
    }
  })
}

type RatedBand = BottlePriceBand & { avg: number }

/**
 * The cheapest price range that scores within half a point of the best one:
 * where paying more stops adding much. Null when too few ranges have enough
 * wines to compare, when only the priciest range qualifies, which would just
 * say "spend more", or when a range with a wine or two scores higher still:
 * the chart shows that average, so a "best range" beside it would read as wrong.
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

/** "1 favorite, 2 opened again", or nothing while there are none. */
export function cellarCounts(wines: Wine[]): string {
  const favorites = wines.filter((wine) => isWineFavorite(wine)).length
  const repeats = wines.filter((wine) => timesTried(wine) > 1).length
  const parts = []
  if (favorites > 0) parts.push(`${favorites} ${favorites === 1 ? 'favorite' : 'favorites'}`)
  if (repeats > 0) parts.push(`${repeats} opened again`)
  return parts.join(', ')
}

/** Scored wines a type needs before Stats says how it compares. */
export const LIKED_MIN_IN_TYPE = 3
/** Averages closer than this count as the same, as in priceVerdict. */
const SAME_WITHIN = 0.3

const TYPE_PLURALS: Record<string, string> = { Red: 'reds', White: 'whites', Rosé: 'rosés' }
const typePlural = (type: string) => TYPE_PLURALS[type] ?? `${type.toLowerCase()} wines`

/**
 * "You like reds best". Null until two types have enough scored wines to
 * compare, or when a type with fewer wines averages higher than the "best".
 */
export function likedTypes(byType: { label: string; rated: number; avg: number }[]): string | null {
  const types = byType
    .filter((row) => row.rated >= LIKED_MIN_IN_TYPE)
    .map((row) => ({ ...row, avg: shownAverage(row.avg) }))
    .sort((a, b) => b.avg - a.avg || b.rated - a.rated)
  if (types.length < 2) return null
  const top = types.filter((row) => types[0]!.avg - row.avg < SAME_WITHIN - 1e-9)
  const beaten = byType.some((row) => row.rated > 0 && shownAverage(row.avg) > types[0]!.avg)
  if (top.length === 1 && beaten) return null
  if (top.length === 1) return `You like ${typePlural(top[0]!.label)} best`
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
    counts[Math.max(1, Math.round(score)) - 1]! += 1
  }
  const most = Math.max(...counts)
  const peaks = most === 0 ? [] : counts.flatMap((count, index) => (count === most ? [index + 1] : []))
  return { counts, rated, peaks }
}
