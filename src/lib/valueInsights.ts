import { wineEnjoyment } from './ranking'
import { resolveWinePrices } from './winePrice'
import type { Wine } from '../types'

/**
 * Value insights on Stats (Pro, DEVELOPMENT_PLAN #33): does spending more
 * buy more enjoyment for this person, and where do they find great wine for
 * less? Bottle prices only; glass prices aren't comparable.
 */
export const VALUE_MIN_PRICED = 6
export const VALUE_MIN_IN_GROUP = 2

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
const round1 = (x: number) => Math.round(x * 10) / 10

export interface PriceVerdict {
  /** Bottles under this price are "cheaper", the rest "pricier". */
  split: number
  cheaperAvg: number
  pricierAvg: number
  cheaperCount: number
  pricierCount: number
  sentence: string
}

/** Split the priced bottles at the median price and compare enjoyment. */
export function priceVerdict(wines: Wine[]): PriceVerdict | null {
  const rows = priced(wines).sort((a, b) => a.price - b.price)
  if (rows.length < VALUE_MIN_PRICED) return null
  const middle = rows[Math.floor(rows.length / 2)]!.price
  // A round number people read easily, and never one that puts everything on one side.
  let split = Math.max(5, Math.round(middle / 5) * 5)
  let cheaper = rows.filter((r) => r.price < split)
  let pricier = rows.filter((r) => r.price >= split)
  if (!cheaper.length || !pricier.length) {
    split = middle
    cheaper = rows.filter((r) => r.price < split)
    pricier = rows.filter((r) => r.price >= split)
  }
  if (cheaper.length < VALUE_MIN_IN_GROUP || pricier.length < VALUE_MIN_IN_GROUP) return null
  const cheaperAvg = round1(mean(cheaper.map((r) => r.enjoyment)))
  const pricierAvg = round1(mean(pricier.map((r) => r.enjoyment)))
  const gap = round1(pricierAvg - cheaperAvg)
  const price = `$${formatPrice(split)}`
  const under = `under ${price}`
  const over = `${price} and up`
  const c = cheaperAvg.toFixed(1)
  const p = pricierAvg.toFixed(1)
  let sentence: string
  if (gap <= -0.3) sentence = `You enjoy cheaper bottles more: ${c} on average ${under}, ${p} for ${over}.`
  else if (gap < 0.3) sentence = `You enjoy bottles ${under} as much as pricier ones: ${c} against ${p}.`
  else if (gap < 1) sentence = `Pricier bottles score a little higher for you: ${p} for ${over}, ${c} ${under}.`
  else sentence = `Spending more pays off for you: ${p} on average for ${over}, ${c} ${under}.`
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
 * Regions or grapes where this person scores wines at or above their own
 * average, cheapest first: "great wine for less".
 */
export function greatForLess(wines: Wine[], by: 'region' | 'varietal', limit = 3): ValueGroup[] {
  const rows = priced(wines)
  if (rows.length < VALUE_MIN_PRICED) return []
  const overall = mean(rows.map((r) => r.enjoyment))
  const groups = new Map<string, Priced[]>()
  for (const row of rows) {
    const label = (by === 'region' ? row.wine.region : row.wine.varietal).trim()
    if (!label) continue
    groups.set(label, [...(groups.get(label) ?? []), row])
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length >= VALUE_MIN_IN_GROUP)
    .map(([label, list]) => ({
      label,
      count: list.length,
      avg: round1(mean(list.map((r) => r.enjoyment))),
      avgPrice: Math.round(mean(list.map((r) => r.price))),
    }))
    .filter((g) => g.avg >= overall)
    .sort((a, b) => a.avgPrice - b.avgPrice || b.avg - a.avg)
    .slice(0, limit)
}

export function formatPrice(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}
