import { REGIONS, VARIETALS } from '../scanner'
import { containsPhrase, findPhrase, findRegion } from '../textMatch'
import { compositeScore } from './ranking'
import { menuWineKind } from './menuWineType'
import { snapScore } from './scoreScale'
import type { RankingPreference, Wine, WineType } from '../types'
import { quizFit, type TastePrior } from './tasteQuiz'
import { producerMissing } from './wineWords'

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
  /** For the taste quiz: see `WineDescriptor` in `tasteQuiz.ts`. */
  basis?: string
  /**
   * See `WineDescriptor` in `tasteQuiz.ts`. It narrows the ratings behind a grape too.
   * Left out, it is `type`, so a saved wine follows the same rule as its scan card (#557).
   */
  grapeType?: WineType | null
}

export interface ScorePrediction {
  /** Out of 10, on the app's score steps. */
  score: number
  confidence: 'low' | 'medium' | 'high'
  /** Plain words on what the guess rests on, e.g. "your 4 Pinot Noirs". */
  basis: string
  /** True when this exact wine is already in the cellar. */
  alreadyRated: boolean
  /**
   * True while the guess starts from the taste quiz, before enough wines are
   * rated to predict from the cellar. Free accounts see these.
   */
  fromQuiz: boolean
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

/**
 * The wine as every part of the guess reads it: a grape speaks only for a wine of its
 * own type, in the ratings, the quiz's grape answers and the quiz's taste profile.
 */
function withTypeRule(wine: WineLike): WineLike {
  const { type } = wine
  if (!type || wine.grapeType !== undefined) return wine
  const text = `${wine.varietal ?? ''} ${wine.name} ${wine.extraText ?? ''}`
  const grape = findPhrase(text, VARIETALS)
  if (!grape || grape[1] === type || wine.basis != null) return { ...wine, grapeType: type }
  // A sparkling Pinot Noir doesn't taste like a red one. The profile comes from where the scan
  // card's does, which knows styles too: a White Zinfandel, a Moscato d'Asti.
  const name = [wine.name, wine.varietal, wine.region].filter(Boolean).join(', ')
  const kind = menuWineKind({ name, blurb: wine.extraText, section: type })
  // It can read the words as another type than the wine's own: then none of them names the profile.
  return { ...wine, grapeType: type, basis: kind.type === type ? kind.basis : '' }
}

function sameWine(a: WineLike, b: Wine): boolean {
  const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  if (!norm(a.name) || norm(a.name) !== norm(b.name)) return false
  if (norm(a.winery) && norm(b.winery)) return norm(a.winery) === norm(b.winery)
  return !producerMissing(a, b)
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
 *
 * `known` is this wine's own rated bottle when the caller has already matched
 * it (a scan card), or null when it has none. Left out, it is looked up by name.
 */
export function predictScore(
  wineToScore: WineLike,
  cellar: readonly Wine[],
  pref: RankingPreference,
  tastePrior?: TastePrior | null,
  known?: Wine | null,
): ScorePrediction | null {
  const target = withTypeRule(wineToScore)
  const rated = cellar.filter((wine) => wine.status !== 'wishlist' && compositeScore(wine, pref) > 0)
  const quiz = tastePrior ? quizFit(tastePrior, target) : null
  const fromQuiz = rated.length < PREDICTION_MIN_RATED
  if (fromQuiz && !quiz) return null

  const exact = known === undefined ? rated.find((wine) => sameWine(target, wine)) : known
  if (exact) {
    return {
      score: compositeScore(exact, pref),
      confidence: 'high',
      basis: 'you have rated this one',
      alreadyRated: true,
      fromQuiz: false,
    }
  }

  // The starting point: their average once there are enough ratings, the
  // taste quiz before that.
  const overall = fromQuiz ? quiz!.score : average(rated.map((wine) => compositeScore(wine, pref)))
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

  const grape = target.grapeType === null ? undefined : grapeOf(target)
  if (grape) {
    const scores = rated
      .filter((wine) => {
        if (target.grapeType && wine.type !== target.grapeType) return false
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

  // Once the cellar is the starting point, the quiz still counts a little,
  // about as much as one rated bottle of the grape, and fades as ratings grow.
  if (!fromQuiz && quiz) {
    signals.push({ avg: quiz.score, count: 1, weight: 1, basis: 'your taste quiz' })
  }

  // The starting point counts as two wines of evidence, so one bottle of a
  // grape moves the guess but does not decide it.
  const prior = 2
  const evidence = signals.reduce((sum, s) => sum + s.weight * s.count, 0)
  const raw = (prior * overall + signals.reduce((sum, s) => sum + s.weight * s.count * s.avg, 0)) / (prior + evidence)

  // Name the most specific thing the guess rests on: signals are pushed
  // winery, grape, region, type, then the quiz, so the first is the most telling.
  const basis = signals[0]?.basis ?? (fromQuiz ? 'your taste quiz' : `your average across ${rated.length} wines`)

  return {
    score: snapScore(raw),
    // A guess from the quiz alone stays low confidence however it lands.
    confidence: fromQuiz ? (evidence >= 2 ? 'medium' : 'low') : evidence >= 5 ? 'high' : evidence >= 2 ? 'medium' : 'low',
    basis,
    alreadyRated: false,
    fromQuiz,
  }
}
