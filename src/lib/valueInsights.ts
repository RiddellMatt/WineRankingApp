import { compositeScore, wineEnjoyment } from './ranking'
import { shownAverage } from './scoreScale'
import { resolveWinePrices } from './winePrice'
import type { RankingPreference, Wine } from '../types'

/**
 * Value insights on Stats (Pro, DEVELOPMENT_PLAN #33): does spending more
 * buy more enjoyment for this person, and where do they find great wine for
 * less? Bottle prices only; glass prices aren't comparable.
 */
export const VALUE_MIN_PRICED = 6
export const VALUE_MIN_IN_GROUP = 2
/** Wines needed on each side of the price split before comparing them. */
export const VERDICT_MIN_PER_SIDE = 3

interface Priced {
  wine: Wine
  price: number
  enjoyment: number
}

function priced(wines: Wine[]): Priced[] {
  return wines.flatMap((wine) => {
    if (wine.status === 'wishlist') return []
    const price = resolveWinePrices(wine).bottlePrice
    const enjoyment = wineEnjoyment(wine)
    if (price == null || price <= 0 || enjoyment <= 0) return []
    return [{ wine, price, enjoyment }]
  })
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

export interface PriceVerdict {
  /** Bottles under this price are "cheaper", the rest "pricier". */
  split: number
  cheaperAvg: number
  pricierAvg: number
  cheaperCount: number
  pricierCount: number
  /** The finding alone: the averages and counts behind it stand next to it. */
  sentence: string
}

/** Split the priced bottles at the median price and compare enjoyment. */
export function priceVerdict(wines: Wine[]): PriceVerdict | null {
  const rows = priced(wines).sort((a, b) => a.price - b.price)
  if (rows.length < VALUE_MIN_PRICED) return null
  const middle = rows[Math.floor(rows.length / 2)]!.price
  // A round number people read easily, then the median itself, then the price that
  // splits the rest most evenly: whichever first leaves enough wines on each side.
  const balance = (price: number) => Math.abs(rows.filter((r) => r.price < price).length - rows.length / 2)
  const others = [...new Set(rows.map((r) => r.price))].sort((a, b) => balance(a) - balance(b))
  const split = [Math.max(5, Math.round(middle / 5) * 5), middle, ...others].find((price) => {
    const under = rows.filter((r) => r.price < price).length
    return under >= VERDICT_MIN_PER_SIDE && rows.length - under >= VERDICT_MIN_PER_SIDE
  })
  if (split == null) return null
  const cheaper = rows.filter((r) => r.price < split)
  const pricier = rows.filter((r) => r.price >= split)
  const cheaperAvg = shownAverage(mean(cheaper.map((r) => r.enjoyment)))
  const pricierAvg = shownAverage(mean(pricier.map((r) => r.enjoyment)))
  // To the hundredth: averages can sit on a quarter step, so 0.25 must not round up to 0.3.
  const gap = Math.round((pricierAvg - cheaperAvg) * 100) / 100
  let sentence: string
  if (gap <= -0.3) sentence = 'You enjoy cheaper bottles more'
  else if (gap < 0.3) sentence = `You enjoy bottles under $${formatPrice(split)} as much as pricier ones`
  else if (gap < 1) sentence = 'Pricier bottles score a little higher for you'
  else sentence = 'Spending more pays off for you'
  return {
    split,
    cheaperAvg,
    pricierAvg,
    cheaperCount: cheaper.length,
    pricierCount: pricier.length,
    sentence,
  }
}

export interface ValueGroup {
  label: string
  count: number
  avg: number
  avgPrice: number
}

/**
 * Regions or grapes this person scores at or above their usual score while
 * paying less than their average price, cheapest first: "great wine for less".
 * Scores are the cellar's, over every scored wine, so they agree with the
 * place and grape tables on Stats.
 */
export function greatForLess(
  wines: Wine[],
  by: 'region' | 'varietal',
  rankingPreference: RankingPreference,
  limit = 3,
): ValueGroup[] {
  const rows = priced(wines)
  if (rows.length < VALUE_MIN_PRICED) return []
  const prices = new Map(rows.map((r) => [r.wine, r.price]))
  const overallPrice = mean(rows.map((r) => r.price))
  const scored = wines
    .map((wine) => ({ wine, score: compositeScore(wine, rankingPreference), price: prices.get(wine) }))
    .filter((r) => r.score > 0)
  const overall = mean(scored.map((r) => r.score))
  const groups = new Map<string, typeof scored>()
  for (const row of scored) {
    const label = row.wine[by].trim()
    if (!label) continue
    groups.set(label, [...(groups.get(label) ?? []), row])
  }
  return [...groups.entries()]
    .map(([label, list]) => ({ label, list, paid: list.flatMap((r) => (r.price == null ? [] : [r.price])) }))
    .filter(({ list, paid }) => paid.length >= VALUE_MIN_IN_GROUP && mean(list.map((r) => r.score)) >= overall)
    .map(({ label, list, paid }) => ({
      label,
      count: list.length,
      avg: mean(list.map((r) => r.score)),
      avgPrice: Math.round(mean(paid)),
    }))
    .filter((g) => g.avgPrice < overallPrice)
    .sort((a, b) => a.avgPrice - b.avgPrice || b.avg - a.avg)
    .slice(0, limit)
}

export function formatPrice(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}
