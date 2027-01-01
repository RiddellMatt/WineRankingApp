import type { RankingPreference, SortKey, Wine } from '../types'
import { compositeScore } from './ranking'
import { sortPrice } from './winePrice'

export interface CellarBand {
  label: string
  wines: Wine[]
}

/** Too few wines for headings to help anyone find their place. */
const MIN_WINES = 5
/** Fewer wines than this under each heading and the headings would be most of the list. */
const MIN_PER_BAND = 3

/** Letters an accent can't be taken off, filed where the list's order puts them. */
const FILED_UNDER: Record<string, string> = { Æ: 'A', Ø: 'O', Œ: 'O', Ł: 'L', Đ: 'D', ß: 'S' }

/** The heading a score goes under, in every list ordered by score. */
export function scoreBand(score: number): string {
  if (score <= 0) return 'Not rated yet'
  if (score >= 9) return '9 and up'
  return score < 5 ? 'Under 5' : `In the ${Math.floor(score)}s`
}

function bandLabel(wine: Wine, sort: SortKey, preference: RankingPreference): string {
  switch (sort) {
    case 'name': {
      const first = wine.name.trim().normalize('NFD').charAt(0).toUpperCase()
      if (/\p{L}/u.test(first)) return FILED_UNDER[first] ?? first
      return /\d/.test(first) ? '0 to 9' : 'Symbols'
    }
    case 'vintage':
      return wine.vintage ? String(wine.vintage) : 'No vintage'
    case 'price': {
      // To the dollar, as prices are shown.
      const price = Math.round(sortPrice(wine))
      if (price < 0) return 'No price'
      if (price >= 100) return '$100 and up'
      if (price >= 50) return '$50 to $99'
      return price >= 25 ? '$25 to $49' : 'Under $25'
    }
    case 'addedAt':
      return `Added ${new Date(wine.addedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`
    default:
      return scoreBand(compositeScore(wine, preference))
  }
}

/**
 * The sorted list cut where its order passes a landmark: a whole point, a letter, a
 * year, a month. Never reorders. Empty when headings wouldn't help (a short list, one
 * heading, a heading for every wine or two) or wouldn't be true (a language that files
 * a letter elsewhere would need the same heading twice).
 */
export function cellarBands(sorted: readonly Wine[], sort: SortKey, preference: RankingPreference): CellarBand[] {
  if (sorted.length < MIN_WINES) return []
  const bands: CellarBand[] = []
  for (const wine of sorted) {
    const label = bandLabel(wine, sort, preference)
    const last = bands[bands.length - 1]
    if (last?.label === label) last.wines.push(wine)
    else bands.push({ label, wines: [wine] })
  }
  if (bands.length < 2 || sorted.length / bands.length < MIN_PER_BAND) return []
  return new Set(bands.map((band) => band.label)).size === bands.length ? bands : []
}
