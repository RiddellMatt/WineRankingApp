import { REGIONS, VARIETALS } from '../scanner'
import { containsPhrase, findPhrase, findRegion } from '../textMatch'
import { compositeScore } from './ranking'
import { snapScore } from './scoreScale'
import type { RankingPreference, Wine, WineType } from '../types'

/** Rated wines needed before a prediction means anything. */
export const PREDICTION_MIN_RATED = 3

export interface WineLike {
  name: string
  winery?: string
  varietal?: string
  region?: string
  type?: WineType | null
  /** Free text from a menu or label, searched for a grape and region. */
  extraText?: string
}

export interface ScorePrediction {
  /** Out of 10, on the app's score steps. */
  score: number
  confidence: 'low' | 'medium' | 'high'
  /** Plain words on what the guess rests on, e.g. "your 4 Pinot Noirs". */
  basis: string
  /** True when this exact wine is already in the cellar. */
  alreadyRated: boolean
}

interface Signal {
  avg: number
  count: number
  weight: number
  /** e.g. "your 4 Pinot Noirs" */
  basis: string
}

const wines = (n: number) => (n === 1 ? 'wine' : 'wines')

const titleCase = (s: string) => s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())

function grapeOf(wine: WineLike): string | undefined {
  const text = `${wine.varietal ?? ''} ${wine.name} ${wine.extraText ?? ''}`
  return findPhrase(text, VARIETALS)?.[0]
}

function regionOf(wine: WineLike): string | undefined {
  const text = `${wine.region ?? ''} ${wine.name} ${wine.extraText ?? ''}`
  return findRegion(text, REGIONS)
}

function sameWine(a: WineLike, b: Wine): boolean {
  const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  if (!norm(a.name) || norm(a.name) !== norm(b.name)) return false
  return !norm(a.winery) || !norm(b.winery) || norm(a.winery) === norm(b.winery)
}

function average(scores: number[]): number {
  return scores.reduce((sum, s) => sum + s, 0) / scores.length
}

/**
 * How the person would probably rate a wine, from the wines they have rated.
 *
 * Each thing the wine shares with their cellar (winery, grape, region, type)
 * pulls the guess toward their average for it, more strongly the more wines
 * back it up. With little evidence the guess stays near their overall
 * average. Returns null until enough wines are rated.
 */
export function predictScore(
  target: WineLike,
  cellar: readonly Wine[],
  pref: RankingPreference,
): ScorePrediction | null {
  const rated = cellar.filter((wine) => wine.status !== 'wishlist' && compositeScore(wine, pref) > 0)
  if (rated.length < PREDICTION_MIN_RATED) return null

  const exact = rated.find((wine) => sameWine(target, wine))
  if (exact) {
    return {
      score: compositeScore(exact, pref),
      confidence: 'high',
      basis: 'you have rated this one',
      alreadyRated: true,
    }
  }

  const overall = average(rated.map((wine) => compositeScore(wine, pref)))
  const signals: Signal[] = []

  const winery = target.winery?.trim().toLowerCase()
  if (winery) {
    const scores = rated
      .filter((wine) => wine.winery.trim().toLowerCase() === winery)
      .map((wine) => compositeScore(wine, pref))
    if (scores.length > 0) {
      const n = scores.length
      signals.push({ avg: average(scores), count: n, weight: 1.5, basis: `your ${n} ${target.winery!.trim()} ${wines(n)}` })
    }
  }

  const grape = grapeOf(target)
  if (grape) {
    const scores = rated
      .filter((wine) => {
        const own = grapeOf(wine)
        return own != null && (own === grape || containsPhrase(own, grape) || containsPhrase(grape, own))
      })
      .map((wine) => compositeScore(wine, pref))
    if (scores.length > 0) {
      const n = scores.length
      const name = titleCase(grape)
      signals.push({ avg: average(scores), count: n, weight: 1.2, basis: n === 1 ? `the ${name} you rated` : `your ${n} ${name}s` })
    }
  }

  const region = regionOf(target)
  if (region) {
    const scores = rated.filter((wine) => regionOf(wine) === region).map((wine) => compositeScore(wine, pref))
    if (scores.length > 0) {
      const n = scores.length
      signals.push({ avg: average(scores), count: n, weight: 1, basis: `your ${n} ${wines(n)} from ${titleCase(region)}` })
    }
  }

  if (target.type) {
    const scores = rated.filter((wine) => wine.type === target.type).map((wine) => compositeScore(wine, pref))
    if (scores.length > 0) {
      const n = scores.length
      signals.push({ avg: average(scores), count: n, weight: 0.5, basis: `your ${n} ${target.type.toLowerCase()} ${wines(n)}` })
    }
  }

  // The overall average counts as two wines of evidence, so one bottle of a
  // grape moves the guess but does not decide it.
  const prior = 2
  const evidence = signals.reduce((sum, s) => sum + s.weight * s.count, 0)
  const raw = (prior * overall + signals.reduce((sum, s) => sum + s.weight * s.count * s.avg, 0)) / (prior + evidence)

  // Name the most specific thing the guess rests on: signals are pushed
  // winery, grape, region, then type, so the first is the most telling.
  const basis = signals[0]?.basis ?? `your average across ${rated.length} wines`

  return {
    score: snapScore(raw),
    confidence: evidence >= 5 ? 'high' : evidence >= 2 ? 'medium' : 'low',
    basis,
    alreadyRated: false,
  }
}
