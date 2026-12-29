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

export type ImportError =
  | 'empty'
  | 'not_csv'
  | 'no_name_column'
  | 'no_rating_column'
  | 'no_wines'
  | 'numbers_file'

/**
 * The column titles didn't say which column is the wine and which the rating,
 * and the contents didn't settle it either: ask, with our best guess filled in.
 */
export interface ColumnChoice {
  /** One label per column: its title, or "Column C" when it has none. */
  labels: string[]
  /** Up to three example values per column. */
  examples: string[][]
  name: number | null
  rating: number | null
}

/** Which column is which, when the person picked them. */
export interface ColumnPick {
  name: number
  rating: number
}

export type ImportResult =
  | { ok: true; preview: ImportPreview }
  | { ok: false; error: ImportError }
  | { ok: false; error: 'pick_columns'; choice: ColumnChoice }

export const IMPORT_ERROR_MESSAGES: Record<ImportError, string> = {
  empty: 'That file is empty.',
  not_csv: "That file isn't a CSV export. Save it as CSV and try again.",
  no_name_column: "We couldn't find a column with wine names in that file.",
  no_rating_column: "We couldn't find your ratings in that file. Only rated wines can be imported.",
  no_wines: 'There were no rated wines in that file.',
  numbers_file:
    "That's a Numbers file. In Numbers, choose File → Export To → Excel or CSV, then pick the new file.",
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

const NAMED_CODES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }

/** CellarTracker writes letters outside its own alphabet as web page codes: "&#1055;" is "П". */
export function decodeTextCodes(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|quot|apos|lt|gt|nbsp));/gi, (code, hex, dec, name) => {
    if (name) return NAMED_CODES[name.toLowerCase()]
    const point = hex ? parseInt(hex, 16) : Number(dec)
    const valid = point >= 32 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
    return valid ? String.fromCodePoint(point) : code
  })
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
  name: ['wine name', 'wine', 'name', 'wine label', 'label', 'bottle', 'cuvee', 'cuvée', 'title'],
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
  rating: [
    'your rating',
    'my rating',
    'my score',
    'rating',
    'score',
    'my',
    'pscore',
    'points',
    'stars',
    'my stars',
    'grade',
    'rate',
  ],
  date: [
    'tasting date',
    'date tasted',
    'consumption date',
    'consumed',
    'scan date',
    'review date',
    'date',
    'date drank',
    'drank',
    'drunk',
    'tasted',
    'when',
  ],
  place: ['scan review location', 'location tasted', 'event location', 'where', 'place'],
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

/**
 * Which app wrote the file. The answer fixes the rating scale, so a title people
 * also type in their own spreadsheet never decides it by itself (#872), and the
 * ratings can overrule the titles. A missed export costs little: its scale is
 * then read from its numbers.
 */
export function detectImportSource(header: string[], ratings: string[] = []): ImportSource {
  const keys = new Set(header.map(headerKey))
  const has = (title: string) => keys.has(headerKey(title))
  // Vivino rates out of 5, so a file rated mostly higher isn't one. A few such
  // cells are mistakes in a real export, and the titles stand.
  const plain = ratings.filter((rating) => splitRating(rating).outOf == null)
  const values = plain.map(ratingValue).filter((value): value is number => value != null && value > 0)
  const vivinoScale = values.filter((value) => value > 5).length * 2 <= values.length
  // Enough alone: Vivino's "Scan/Review Location", and CellarTracker's record numbers.
  if (has('Scan/Review Location') && vivinoScale) return 'vivino'
  if (has('iWine') || has('iNote')) return 'cellartracker'
  // For an export with columns removed: two titles that belong together.
  if (has('Your rating') && (has('Regional wine style') || has('Scan date')) && vivinoScale) return 'vivino'
  // On 100 points, everything up to 50 is the lowest score there is. A file with
  // nothing above 10 is far more likely someone's own list out of 10.
  const highest = highestPlainRating(ratings)
  const outOfTen = highest > 0 && highest <= 10
  if (has('MasterVarietal') && has('TastingDate') && !outOfTen) return 'cellartracker'
  return 'spreadsheet'
}

/** True when a file's header names a wine column and a rating column. */
export function looksLikeWineTable(table: string[][]): boolean {
  return table.slice(0, 5).some((row) => {
    const columns = findColumns(row)
    return columns.name != null && columns.rating != null
  })
}

const RATING_WORDS = /star|rat|score|point|pts|grade|mark|like/
const NAME_WORDS = /wine|name|label|bottle|title|cuvee/

/** A score as people type it: 4, 4.5, 8,5, 92, or a range like 90-92. */
function isScoreLike(value: string): boolean {
  return /^\d{1,3}(?:[.,]\d+)?(?:\s*[-–]\s*\d{1,3})?$/.test(value)
}

interface ColumnStats {
  index: number
  key: string
  /** Share of rows with a value. */
  fill: number
  /** Share of values that look like a score. */
  scoreShare: number
  highest: number
  years: boolean
  money: boolean
  /** Average length times how varied the values are: high for wine names. */
  nameWeight: number
}

function columnStats(header: string[], body: string[][], skip: Set<number>): ColumnStats[] {
  const rows = body.slice(0, 300)
  const width = Math.max(header.length, ...rows.map((row) => row.length))
  const stats: ColumnStats[] = []
  for (let index = 0; index < width; index++) {
    if (skip.has(index)) continue
    const values = rows.map((row) => clean(row[index])).filter(Boolean)
    if (values.length === 0) continue
    const numbers = values.filter(isScoreLike).flatMap(numbersIn)
    const averageLength = values.reduce((sum, v) => sum + v.length, 0) / values.length
    stats.push({
      index,
      key: headerKey(header[index] ?? ''),
      fill: values.length / rows.length,
      scoreShare: values.filter(isScoreLike).length / values.length,
      highest: numbers.length ? Math.max(...numbers) : 0,
      years: numbers.length > 0 && numbers.every((n) => Number.isInteger(n) && n >= 1900 && n <= 2100),
      money: values.some((v) => /[$€£¥]/.test(v)),
      nameWeight: averageLength * (new Set(values.map((v) => v.toLowerCase())).size / values.length),
    })
  }
  return stats
}

/** The best candidate, and whether it clearly beats the next one. */
function pick<T>(ranked: { item: T; strong: boolean; weight: number }[]): { item: T | null; sure: boolean } {
  const sorted = [...ranked].sort((a, b) => Number(b.strong) - Number(a.strong) || b.weight - a.weight)
  const [best, next] = sorted
  if (!best) return { item: null, sure: false }
  if (!next) return { item: best.item, sure: true }
  if (best.strong && !next.strong) return { item: best.item, sure: true }
  return { item: best.item, sure: best.strong === next.strong && best.weight >= next.weight * 1.5 }
}

/**
 * Work out the wine and rating columns from what's in them, for files whose
 * titles we don't recognise. A rating column is mostly numbers no higher than
 * 100 that aren't years or prices; the wine column is the longest, most varied
 * text. Titles that hint at either (Stars, Bottle…) break ties.
 */
export function guessColumns(
  header: string[],
  body: string[][],
  known: { name?: number; rating?: number; taken?: number[] } = {},
): { name: number | null; rating: number | null; sure: boolean } {
  const taken = new Set(known.taken ?? [])
  if (known.name != null) taken.add(known.name)
  if (known.rating != null) taken.add(known.rating)
  const stats = columnStats(header, body, taken)

  let rating = { item: known.rating ?? null, sure: known.rating != null }
  if (known.rating == null) {
    rating = pick(
      stats
        .filter((c) => c.fill >= 0.2 && c.scoreShare >= 0.8 && !c.years && !c.money && c.highest > 0 && c.highest <= 100)
        .map((c) => ({ item: c.index, strong: RATING_WORDS.test(c.key), weight: c.fill })),
    )
  }
  let name = { item: known.name ?? null, sure: known.name != null }
  if (known.name == null) {
    name = pick(
      stats
        .filter((c) => c.index !== rating.item && c.fill >= 0.5 && c.scoreShare <= 0.2 && c.nameWeight >= 3)
        .map((c) => ({ item: c.index, strong: NAME_WORDS.test(c.key), weight: c.nameWeight })),
    )
  }
  return { name: name.item, rating: rating.item, sure: name.sure && rating.sure }
}

function columnLetter(index: number): string {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label
  }
  return label
}

function columnChoice(header: string[], body: string[][], guess: { name: number | null; rating: number | null }): ColumnChoice {
  const width = Math.max(header.length, ...body.slice(0, 50).map((row) => row.length))
  const labels: string[] = []
  const examples: string[][] = []
  for (let i = 0; i < width; i++) {
    labels.push(clean(header[i]) || `Column ${columnLetter(i)}`)
    examples.push(
      body
        .map((row) => clean(row[i]))
        .filter(Boolean)
        .slice(0, 3),
    )
  }
  return { labels, examples, name: guess.name, rating: guess.rating }
}

// ── Values ──────────────────────────────────────────────────────────────────

function clean(value: string | undefined): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return /^(unknown|n\/a|na|none|null|-)$/i.test(text) ? '' : text.slice(0, MAX_FIELD)
}

function numbersIn(value: string): number[] {
  return (value.replace(/,(\d)/g, '.$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
}

/** The scale a fraction names: "9/10", "92/100", "8 out of 10". A date like 4/5/2026 isn't one. */
const OUT_OF = /(?:\/|out of)\s*(100|10|5)(?:\.0+)?(?!\.?\d|\s*\/)/i

/** A rating cell's score, and the scale it names for itself if it is a fraction. */
function splitRating(raw: string): { score: string; outOf: 5 | 10 | 100 | null } {
  const text = raw.replace(/,(\d)/g, '.$1')
  const match = OUT_OF.exec(text)
  const score = match ? text.slice(0, match.index) : ''
  if (!match || !/\d/.test(score)) return { score: text, outOf: null }
  return { score, outOf: Number(match[1]) as 5 | 10 | 100 }
}

/** The highest rating written without its own scale: what the file's scale is read from. */
function highestPlainRating(ratings: string[]): number {
  const plain = ratings.filter((rating) => splitRating(rating).outOf == null)
  return Math.max(0, ...plain.flatMap(numbersIn))
}

/** The number a score stands for. A range like "90-92" counts as its middle. */
function ratingValue(score: string): number | null {
  const values = numbersIn(score).slice(0, 2)
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * Turn a rating into Decanti's 0–10 scale.
 * Vivino rates out of 5. CellarTracker uses 100 points, where 80 is "good"
 * and 100 is perfect, so 80 → 6, 90 → 8, 100 → 10. A fraction is read on its
 * own scale, not the file's.
 */
export function toDecantiScore(raw: string, scale: 5 | 10 | 100): number | null {
  const { score: written, outOf } = splitRating(raw)
  const value = ratingValue(written)
  if (value == null || !Number.isFinite(value) || value <= 0) return null
  const from = outOf ?? scale
  let score: number
  if (from === 5) score = value * 2
  else if (from === 10) score = value
  else score = (value - 50) / 5
  if (score <= 0) score = 0.25
  return snapScore(Math.min(10, score))
}

/**
 * The scale a source uses, or for a spreadsheet the smallest one its numbers
 * fit. A fraction out of 10 beside them means they aren't out of 5.
 */
function ratingScale(source: ImportSource, ratings: string[]): 5 | 10 | 100 {
  if (source === 'vivino') return 5
  if (source === 'cellartracker') return 100
  const highest = highestPlainRating(ratings)
  // "2026/5/10" is a date: a slash before the last one gives it away.
  const outOfTen = ratings.map(splitRating).some(({ score, outOf }) => outOf === 10 && !score.includes('/'))
  if (highest <= 5 && !outOfTen) return 5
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

/** What makes two rows of a file the same wine. */
export function importIdentity(wine: Pick<Wine, 'name' | 'winery' | 'vintage'>): string {
  const norm = (s: string | undefined) =>
    (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return `${norm(wine.name)}|${norm(wine.winery)}|${wine.vintage ?? ''}`
}

// ── Building wines ──────────────────────────────────────────────────────────

interface Options {
  now?: Date
  /** Id generator, for tests. */
  newId?: () => string
}

/** Read a CSV or tab-separated export. */
export function parseWineImport(
  text: string,
  existing: readonly Wine[],
  options: Options = {},
): ImportResult {
  if (!text.trim()) return { ok: false, error: 'empty' }
  if (/^\s*[[{]/.test(text) || /^PK/.test(text)) return { ok: false, error: 'not_csv' }
  return parseWineTable(parseCsv(text), existing, options)
}

/**
 * Turn rows from any export (CSV, Excel, a zip's CSV) into wines. Columns are
 * found by their titles, then by their contents; if neither is sure, the
 * result asks which column is which, and `options.columns` carries the answer.
 */
export function parseWineTable(
  table: string[][],
  existing: readonly Wine[],
  options: Options & { columns?: ColumnPick } = {},
): ImportResult {
  const now = options.now ?? new Date()
  const newId = options.newId ?? (() => crypto.randomUUID())
  table = table.filter((row) => row.some((cell) => cell.trim() !== '')).map((row) => row.map(decodeTextCodes))
  if (table.length === 0) return { ok: false, error: 'empty' }
  if (Math.max(...table.slice(0, 20).map((row) => row.length)) < 2) return { ok: false, error: 'not_csv' }

  // Some exports put a title line above the header: use the first row with a name column.
  const headerIndex = Math.max(0, table.findIndex((row, i) => i < 5 && findColumns(row).name != null))
  let header = table[headerIndex]
  let columns: Columns = findColumns(header)
  let body = table.slice(headerIndex + 1)

  if (options.columns) {
    const { name, rating } = options.columns
    for (const field of Object.keys(columns) as Field[]) {
      if (columns[field] === name || columns[field] === rating) delete columns[field]
    }
    columns = { ...columns, name, rating }
  } else if (columns.name == null || columns.rating == null) {
    const taken = Object.entries(columns)
      .filter(([field]) => field !== 'name' && field !== 'rating')
      .map(([, index]) => index as number)
    const guess = guessColumns(header, body, { name: columns.name, rating: columns.rating, taken })
    // No header row at all: the first row already holds a score where the rating goes.
    if (guess.rating != null && headerIndex === 0 && isScoreLike(clean(header[guess.rating]))) {
      body = table
      header = []
    }
    // Nothing that could be a wine name, or a rating: asking wouldn't help.
    if (guess.name == null) return { ok: false, error: 'no_name_column' }
    if (guess.rating == null) return { ok: false, error: 'no_rating_column' }
    if (!guess.sure) return { ok: false, error: 'pick_columns', choice: columnChoice(header, body, guess) }
    columns = { ...columns, name: guess.name, rating: guess.rating }
  }
  const cell = (row: string[], field: Field) => {
    const index = columns[field]
    return index == null ? '' : clean(row[index])
  }
  const ratings = body.map((row) => cell(row, 'rating'))
  const source = detectImportSource(header, ratings)
  // In CellarTracker's export "Comments" counts other people's replies: it isn't a note.
  // A trimmed export may read as a spreadsheet: there, only a column of counts is dropped.
  if (columns.note != null && headerKey(header[columns.note] ?? '') === 'comments') {
    const trimmed = header.some((title) => ['mastervarietal', 'tastingdate'].includes(headerKey(title)))
    const counts = body.every((row) => /^\d*$/.test(cell(row, 'note')))
    if (source === 'cellartracker' || (trimmed && counts)) delete columns.note
  }
  const scale = ratingScale(source, ratings)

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
    const key = importIdentity(draft)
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
