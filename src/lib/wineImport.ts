import { VARIETALS } from '../scanner'
import { lookupTaste } from '../tasteData'
import { findPhrase } from '../textMatch'
import type { Wine, WineType } from '../types'
import { containsBlockedPhrase } from './contentFilter'
import { snapScore } from './scoreScale'
import { findCellarDuplicate } from './winePours'
import { guessWineType } from './wineTypeGuess'

/**
 * Bring a tasting history in from Vivino, CellarTracker or any spreadsheet.
 *
 * Neither app documents its export columns, so columns are found by a list
 * of likely header names, not fixed positions.
 */

export type ImportSource = 'vivino' | 'cellartracker' | 'spreadsheet'

export const IMPORT_SOURCE_LABELS: Record<ImportSource, string> = {
  vivino: 'Vivino',
  cellartracker: 'CellarTracker',
  spreadsheet: 'your spreadsheet',
}

export interface ImportPreview {
  source: ImportSource
  /** New wines, ready to save. Repeats of one wine in the file are merged into pours. */
  wines: Wine[]
  /** Data rows in the file. */
  rows: number
  /** Rows with no rating of your own. */
  unrated: number
  /** Wines already in the cellar. */
  duplicates: number
  /** Rows without a wine name. */
  invalid: number
  /** Notes left out because they contained blocked words. */
  notesRemoved: number
}

export type ImportError = 'empty' | 'not_csv' | 'no_name_column' | 'no_rating_column' | 'no_wines'

export type ImportResult = { ok: true; preview: ImportPreview } | { ok: false; error: ImportError }

export const IMPORT_ERROR_MESSAGES: Record<ImportError, string> = {
  empty: 'That file is empty.',
  not_csv: "That file isn't a CSV export. Save it as CSV and try again.",
  no_name_column: "We couldn't find a column with wine names in that file.",
  no_rating_column: "We couldn't find your ratings in that file. Only rated wines can be imported.",
  no_wines: 'There were no rated wines in that file.',
}

/** Most wines one import takes. */
export const MAX_IMPORT_WINES = 5000
const MAX_NOTES = 2000
const MAX_FIELD = 200

// ── Reading the file ────────────────────────────────────────────────────────

/** UTF-8 when it decodes cleanly, else Windows-1252 (CellarTracker's default). */
export function decodeImportBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

function sniffDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  let best = ','
  let bestCount = 0
  for (const delimiter of [',', '\t', ';']) {
    let count = 0
    let quoted = false
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted
      else if (!quoted && ch === delimiter) count++
    }
    if (count > bestCount) {
      best = delimiter
      bestCount = count
    }
  }
  return best
}

/** RFC 4180 CSV, with the delimiter sniffed from the header row. */
export function parseCsv(text: string): string[][] {
  const delimiter = sniffDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"' && field === '') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

// ── Columns ─────────────────────────────────────────────────────────────────

function headerKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

type Field =
  | 'name'
  | 'winery'
  | 'vintage'
  | 'type'
  | 'color'
  | 'varietal'
  | 'style'
  | 'appellation'
  | 'subregion'
  | 'region'
  | 'country'
  | 'rating'
  | 'date'
  | 'place'
  | 'review'
  | 'note'
  | 'price'

/** Header names tried for each field, in order. Compared without case or punctuation. */
const ALIASES: Record<Field, string[]> = {
  name: ['wine name', 'wine', 'name', 'wine label', 'label'],
  winery: ['winery', 'producer', 'domaine', 'estate', 'maker'],
  vintage: ['vintage', 'year'],
  type: ['wine type', 'type', 'category'],
  color: ['color', 'colour'],
  varietal: ['varietal', 'master varietal', 'grape', 'grapes', 'variety', 'grape variety'],
  style: ['regional wine style', 'wine style', 'style'],
  appellation: ['appellation'],
  subregion: ['sub region', 'subregion'],
  region: ['region'],
  country: ['country'],
  rating: ['your rating', 'my rating', 'my score', 'rating', 'score', 'my', 'pscore', 'points'],
  date: [
    'tasting date',
    'date tasted',
    'consumption date',
    'consumed',
    'scan date',
    'review date',
    'date',
  ],
  place: ['scan review location', 'location tasted', 'where', 'place'],
  review: ['your review', 'tasting notes', 'tasting note', 'review', 'consumption note'],
  note: ['personal note', 'private note', 'notes', 'note', 'comments'],
  price: ['price', 'my price', 'bottle price', 'purchase price', 'cost'],
}

type Columns = Partial<Record<Field, number>>

function findColumns(header: string[]): Columns {
  const keys = header.map(headerKey)
  const used = new Set<number>()
  const columns: Columns = {}
  // Specific fields first, so "Wine type" is not taken as the wine name.
  const order: Field[] = [
    'style', 'type', 'color', 'varietal', 'winery', 'vintage', 'appellation', 'subregion',
    'country', 'region', 'rating', 'date', 'place', 'review', 'note', 'price', 'name',
  ]
  for (const field of order) {
    for (const alias of ALIASES[field]) {
      const index = keys.findIndex((key, i) => key === headerKey(alias) && !used.has(i))
      if (index >= 0) {
        columns[field] = index
        used.add(index)
        break
      }
    }
  }
  return columns
}

export function detectImportSource(header: string[]): ImportSource {
  const keys = new Set(header.map(headerKey))
  if (keys.has('scanreviewlocation') || keys.has('regionalwinestyle') || keys.has('yourrating')) {
    return 'vivino'
  }
  if (keys.has('iwine') || keys.has('mastervarietal') || keys.has('tastingdate') || keys.has('inote')) {
    return 'cellartracker'
  }
  return 'spreadsheet'
}

// ── Values ──────────────────────────────────────────────────────────────────

function clean(value: string | undefined): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return /^(unknown|n\/a|na|none|null|-)$/i.test(text) ? '' : text.slice(0, MAX_FIELD)
}

function numbersIn(value: string): number[] {
  return (value.replace(/,(\d)/g, '.$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
}

/**
 * Turn a rating into Decanti's 0–10 scale.
 * Vivino rates out of 5. CellarTracker uses 100 points, where 80 is "good"
 * and 100 is perfect, so 80 → 6, 90 → 8, 100 → 10. A range like "90-92"
 * counts as its middle.
 */
export function toDecantiScore(raw: string, scale: 5 | 10 | 100): number | null {
  const values = numbersIn(raw).slice(0, 2)
  if (values.length === 0) return null
  const value = values.reduce((a, b) => a + b, 0) / values.length
  if (!Number.isFinite(value) || value <= 0) return null
  let score: number
  if (scale === 5) score = value * 2
  else if (scale === 10) score = value
  else score = (value - 50) / 5
  if (score <= 0) score = 0.25
  return snapScore(Math.min(10, score))
}

/** The scale a source uses, or for a spreadsheet the smallest one its numbers fit. */
function ratingScale(source: ImportSource, ratings: string[]): 5 | 10 | 100 {
  if (source === 'vivino') return 5
  if (source === 'cellartracker') return 100
  const highest = Math.max(0, ...ratings.flatMap(numbersIn))
  if (highest <= 5) return 5
  if (highest <= 10) return 10
  return 100
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * A date as YYYY-MM-DD. Accepts ISO dates (with or without a time) and
 * slashed dates, read month first unless the first number can't be a month.
 */
export function parseImportDate(raw: string, today = new Date()): string | null {
  const text = raw.trim()
  if (!text) return null
  let year: number
  let month: number
  let day: number
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text)
  const slashed = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(text)
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (slashed) {
    let a = Number(slashed[1])
    let b = Number(slashed[2])
    if (a > 12 && b <= 12) [a, b] = [b, a]
    month = a
    day = b
    year = Number(slashed[3])
    if (year < 100) year += 2000
  } else {
    return null
  }
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  if (year < 1950 || date.getTime() > today.getTime()) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

function parseVintage(raw: string): number | null {
  const match = /\b(1[89]\d{2}|20\d{2})\b/.exec(raw)
  if (!match) return null
  const year = Number(match[1])
  return year <= new Date().getFullYear() + 1 ? year : null
}

function parsePrice(raw: string): number | null {
  const [value] = numbersIn(raw)
  if (value == null || !Number.isFinite(value) || value <= 0 || value > 100000) return null
  return Math.round(value * 100) / 100
}

/** CellarTracker types look like "White - Sparkling" or "Red - Fortified"; Vivino's like "Red wine". */
export function importWineType(...parts: string[]): WineType | undefined {
  const text = parts.join(' ').toLowerCase()
  if (!text.trim()) return undefined
  if (/sparkling|champagne|cava|prosecco|cr[eé]mant|spumante|sekt/.test(text)) return 'Sparkling'
  if (/fortified|\bport\b|sherry|madeira|marsala/.test(text)) return 'Fortified'
  if (/dessert|sweet|ice ?wine|sauternes/.test(text)) return 'Dessert'
  if (/ros[eé]|blush|rosado|rosato/.test(text)) return 'Rosé'
  if (/orange|amber|skin contact/.test(text)) return 'Orange'
  if (/white|blanc|bianco/.test(text)) return 'White'
  if (/\bred\b|rouge|rosso|tinto/.test(text)) return 'Red'
  return undefined
}

function titleCase(value: string): string {
  return value.replace(/(^|[\s\-'’])\p{L}/gu, (c) => c.toUpperCase())
}

function findVarietal(...parts: string[]): { name: string; type: WineType } | undefined {
  const hit = findPhrase(parts.join(' '), VARIETALS)
  return hit ? { name: titleCase(hit[0]), type: hit[1] } : undefined
}

/** "Mendoza, Argentina", from the most specific place the file names. */
function joinRegion(places: string[], country: string): string {
  const parts: string[] = []
  for (const place of [...places, country]) {
    if (place && !parts.some((p) => p.toLowerCase() === place.toLowerCase())) parts.push(place)
  }
  // Keep the most specific place and the country, not every level between.
  if (parts.length > 2 && country) return `${parts[0]}, ${country}`
  return parts.join(', ')
}

/** CellarTracker puts the producer at the start of the wine name. */
function stripProducer(name: string, winery: string): string {
  if (!winery) return name
  const lowerName = name.toLowerCase()
  const lowerWinery = winery.toLowerCase()
  if (lowerName.startsWith(lowerWinery + ' ') && name.length > winery.length + 1) {
    return name.slice(winery.length + 1).trim()
  }
  return name
}

function identity(wine: Pick<Wine, 'name' | 'winery' | 'vintage'>): string {
  const norm = (s: string) =>
    s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return `${norm(wine.name)}|${norm(wine.winery)}|${wine.vintage ?? ''}`
}

// ── Building wines ──────────────────────────────────────────────────────────

interface Options {
  now?: Date
  /** Id generator, for tests. */
  newId?: () => string
}

export function parseWineImport(
  text: string,
  existing: readonly Wine[],
  options: Options = {},
): ImportResult {
  const now = options.now ?? new Date()
  const newId = options.newId ?? (() => crypto.randomUUID())
  if (!text.trim()) return { ok: false, error: 'empty' }
  if (/^\s*[[{]/.test(text) || /^PK/.test(text)) return { ok: false, error: 'not_csv' }

  const table = parseCsv(text)
  if (table.length === 0) return { ok: false, error: 'empty' }
  // Some exports put a title line above the header: use the first row with a name column.
  const headerIndex = table.findIndex((row, i) => i < 5 && findColumns(row).name != null)
  if (headerIndex < 0) {
    return { ok: false, error: table[0].length < 2 ? 'not_csv' : 'no_name_column' }
  }
  const header = table[headerIndex]
  const columns = findColumns(header)
  if (columns.rating == null) return { ok: false, error: 'no_rating_column' }
  const source = detectImportSource(header)
  const body = table.slice(headerIndex + 1)

  const cell = (row: string[], field: Field) => {
    const index = columns[field]
    return index == null ? '' : clean(row[index])
  }
  const scale = ratingScale(source, body.map((row) => cell(row, 'rating')))

  let unrated = 0
  let invalid = 0
  let notesRemoved = 0
  const byIdentity = new Map<string, { wine: Wine; tastings: { triedOn: string | null; score: number; notes: string }[] }>()

  for (const row of body) {
    const rawName = cell(row, 'name')
    if (!rawName) {
      invalid++
      continue
    }
    const score = toDecantiScore(cell(row, 'rating'), scale)
    if (score == null) {
      unrated++
      continue
    }
    const winery = cell(row, 'winery')
    const name = stripProducer(rawName, winery)
    const style = cell(row, 'style')
    const varietalText = cell(row, 'varietal')
    const varietal =
      (varietalText ? { name: varietalText } : undefined) ?? findVarietal(style, name)
    const typeText = `${cell(row, 'type')} ${cell(row, 'color')}`
    const type: WineType =
      importWineType(typeText) ??
      importWineType(style) ??
      guessWineType(name, varietal?.name, style) ??
      findVarietal(varietal?.name ?? '', name)?.type ??
      'Red'
    const region = joinRegion(
      [cell(row, 'appellation'), cell(row, 'subregion'), cell(row, 'region')],
      cell(row, 'country'),
    )
    const triedOn = parseImportDate(cell(row, 'date'), now)

    const noteIndexes = [columns.review, columns.note].filter((i): i is number => i != null)
    let notes = [...new Set(noteIndexes.map((i) => (row[i] ?? '').trim()).filter(Boolean))]
      .join('\n\n')
      .slice(0, MAX_NOTES)
    if (notes && containsBlockedPhrase(notes)) {
      notes = ''
      notesRemoved++
    }

    const draft = {
      name: titleCaseIfShouting(name),
      winery: titleCaseIfShouting(winery),
      vintage: parseVintage(cell(row, 'vintage')),
    }
    const key = identity(draft)
    const tasting = { triedOn, score, notes }
    const known = byIdentity.get(key)
    if (known) {
      known.tastings.push(tasting)
      continue
    }
    if (byIdentity.size >= MAX_IMPORT_WINES) continue

    const price = parsePrice(cell(row, 'price'))
    // Style names like "Champagne" match a place, not a grape: don't repeat the region.
    const varietalName =
      varietal?.name && !(varietalText === '' && region.toLowerCase().includes(varietal.name.toLowerCase()))
        ? varietal.name
        : ''
    const wine: Wine = {
      id: newId(),
      ...draft,
      type,
      varietal: varietalName,
      region,
      glassPrice: null,
      bottlePrice: price,
      price,
      ratingEnjoyment: score,
      ratingValue: null,
      ratingScale: 10,
      ratingBuyAgain: null,
      rating: score,
      notes: '',
      tastingTags: [],
      withFriendIds: [],
      purchasedAt: cell(row, 'place'),
      triedOn: null,
      pours: [],
      photos: [],
      taste: lookupTaste(varietalName, draft.name, type).taste,
      tasteSource: 'typical',
      status: 'tried',
      addedAt: 0,
    }
    byIdentity.set(key, { wine, tastings: [tasting] })
  }

  let duplicates = 0
  const wines: Wine[] = []
  const nowMs = now.getTime()
  let order = 0
  for (const { wine, tastings } of byIdentity.values()) {
    if (findCellarDuplicate(existing, wine)) {
      duplicates++
      continue
    }
    // Oldest tasting first; the latest rating is the one that counts.
    const sorted = [...tastings].sort((a, b) => (a.triedOn ?? '9999').localeCompare(b.triedOn ?? '9999'))
    const latest = [...sorted].reverse().find((t) => t.triedOn) ?? sorted[sorted.length - 1]
    const first = sorted[0]
    const notes = [...new Set(sorted.map((t) => t.notes).filter(Boolean))].join('\n\n').slice(0, MAX_NOTES)
    const firstDate = first.triedOn ? new Date(`${first.triedOn}T12:00:00`).getTime() : NaN
    wines.push({
      ...wine,
      ratingEnjoyment: latest.score,
      rating: latest.score,
      notes,
      triedOn: first.triedOn,
      pours: sorted.slice(1, 51).map((t) => ({ triedOn: t.triedOn })),
      // Dated wines sort by when they were tasted; undated ones keep file order.
      addedAt: Number.isFinite(firstDate) ? Math.min(firstDate, nowMs) : nowMs - 1000 * (byIdentity.size - order),
    })
    order++
  }

  if (wines.length === 0 && duplicates === 0) return { ok: false, error: 'no_wines' }
  return {
    ok: true,
    preview: {
      source,
      wines,
      rows: body.length,
      unrated,
      duplicates,
      invalid,
      notesRemoved,
    },
  }
}

/** "CHATEAU MARGAUX" → "Chateau Margaux"; mixed case stays as written. */
function titleCaseIfShouting(value: string): string {
  if (value.length > 3 && value === value.toUpperCase() && /\p{L}/u.test(value)) {
    return titleCase(value.toLowerCase())
  }
  return value
}

/**
 * Split an import for a free account: the best-rated wines that fit now,
 * and the rest to keep until the account goes Pro.
 */
export function splitImportForPlan(
  wines: Wine[],
  freeSlots: number | null,
): { now: Wine[]; later: Wine[] } {
  if (freeSlots == null) return { now: wines, later: [] }
  const slots = Math.max(0, freeSlots)
  const ranked = [...wines].sort((a, b) => b.ratingEnjoyment - a.ratingEnjoyment || a.addedAt - b.addedAt)
  const keep = new Set(ranked.slice(0, slots))
  return {
    now: wines.filter((wine) => keep.has(wine)),
    later: wines.filter((wine) => !keep.has(wine)),
  }
}

/** The best few, for the preview. */
export function topImportedWines(wines: Wine[], count = 3): Wine[] {
  return [...wines].sort((a, b) => b.ratingEnjoyment - a.ratingEnjoyment).slice(0, count)
}
