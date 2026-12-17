import { compositeScore } from './ranking'
import type { RankingPreference, Wine } from '../types'

/**
 * The cellar as a spreadsheet: free for everyone, so years of ratings are
 * never locked in. The full backup (with photos, taste and pours) stays a
 * Pro file that Restore can read back.
 */
const COLUMNS = [
  'Status',
  'Name',
  'Winery',
  'Vintage',
  'Type',
  'Grape',
  'Region',
  'Your rating',
  'Value rating',
  'Rank score',
  'Bottle price',
  'Glass price',
  'Tried on',
  'Times opened',
  'Tags',
  'Notes',
] as const

/** Quotes a cell when it holds a comma, quote or line break, as RFC 4180 asks. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(text) && typeof value === 'string' ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

function rating(value: number | null | undefined): number | '' {
  return value && value > 0 ? value : ''
}

export function cellarToCsv(wines: readonly Wine[], preference: RankingPreference): string {
  const rows = wines.map((wine) => {
    const tried = wine.status !== 'wishlist'
    const score = tried ? compositeScore(wine, preference) : 0
    return [
      tried ? 'Tried' : 'Want to try',
      wine.name,
      wine.winery,
      wine.vintage,
      wine.type,
      wine.varietal,
      wine.region,
      rating(wine.ratingEnjoyment),
      rating(wine.ratingValue),
      score > 0 ? Math.round(score * 100) / 100 : '',
      wine.bottlePrice ?? (wine.glassPrice ? null : wine.price),
      wine.glassPrice,
      wine.triedOn,
      tried ? 1 + (wine.pours?.length ?? 0) : '',
      (wine.tastingTags ?? []).join('; '),
      wine.notes,
    ]
      .map(csvCell)
      .join(',')
  })
  // A byte-order mark so Excel reads accents (Rosé, Grüner) correctly.
  return '\uFEFF' + [COLUMNS.join(','), ...rows].join('\r\n') + '\r\n'
}
