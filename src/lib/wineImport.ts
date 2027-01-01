import { VARIETALS } from '../scanner'
import { lookupTaste } from '../tasteData'
import { containsPhrase, findPhrase } from '../textMatch'
import type { Wine, WineType } from '../types'
import { containsBlockedPhrase } from './contentFilter'
import { snapScore } from './scoreScale'
import { cellarLookup } from './winePours'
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
  /** New wines with a rating, ready to save. Repeats of one wine in the file are merged into pours. */
  wines: Wine[]
  /** New wines without a rating of your own, just as ready, if the person wants them too (#939). */
  unratedWines: Wine[]
  /** Set when no column was read as the ratings: what to ask when there is one after all. */
  noRatings: ColumnChoice | null
  /** Data rows in the file. */
  rows: number
  /** Wines not in the cellar yet that have no rating of your own: an empty cell, "0", "NR". */
  unrated: number
  /** Wines not in the cellar yet whose rating is there but can't be read, such as "A-". */
  unreadable: number
  /** One of those ratings, as written. */
  unreadableExample: string
  /** The scale a spreadsheet's plain numbers were read on; null when it has none, or an app wrote the file. */
  scale: Scale | null
  /** Ids of the wines whose price is there but can't be read: it is left blank. */
  unreadPrices: string[]
  /** Ids of the wines saved as Red only because nothing in the file says what they are (#998). */
  unknownTypes: string[]
  /** The file says how many bottles there are, which isn't imported (#998). */
  bottleCounts: boolean
  /** Wines already in the cellar, rated in the file or not. */
  duplicates: number
  /** Rows without a wine name. */
  invalid: number
  /** Notes left out because they contained blocked words. */
  notesRemoved: number
  /** The same, for `unratedWines`. */
  unratedNotesRemoved: number
}

export type ImportError =
  | 'empty'
  | 'not_csv'
  | 'no_name_column'
  | 'no_wines'
  | 'numbers_file'

/** The rating column, or that the file has none. */
export type RatingColumn = number | 'none'

/** No rating could be read, and `example` is one of them. */
export interface UnreadableRatings {
  ok: false
  error: 'unreadable_ratings'
  example: string
}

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
  rating: RatingColumn
  /** Filled in from what the column holds: its title doesn't say it is the wine, or the rating. */
  nameGuessed: boolean
  ratingGuessed: boolean
  /** Per column: with it as the rating, the first row could be a wine or the titles ("5 stars"), so ask that too. */
  firstRowUnclear: boolean[]
  /** The same with no rating column at all. */
  firstRowUnclearWithout: boolean
  /** The title of the column read as the ratings, when it has none. Only on a preview's `noRatings`. */
  emptyColumn?: string
  /** Columns of numbers that could be ratings and weren't used as them. Only on a preview's `noRatings`. */
  unused?: string[]
}

/** Which column is which, when the person picked them, and what the first row is when that was asked. */
export interface ColumnPick {
  name: number
  rating: RatingColumn
  firstRow?: 'wine' | 'titles' | null
}

export type ImportResult =
  | { ok: true; preview: ImportPreview }
  | { ok: false; error: ImportError }
  | { ok: false; error: 'pick_columns'; choice: ColumnChoice }
  | UnreadableRatings

export const IMPORT_ERROR_MESSAGES: Record<ImportError, string> = {
  empty: 'That file is empty.',
  not_csv: "That file isn't a CSV export. Save it as CSV and try again.",
  no_name_column: "We couldn't find a column with wine names in that file.",
  no_wines: 'There were no wines in that file.',
  numbers_file:
    "That's a Numbers file. In Numbers, choose File → Export To → Excel or CSV, then pick the new file.",
}

/** `asked`: on the step that asks which column is which, where the way on without ratings is a choice, not the file. */
export function unreadableRatingsMessage(example: string, asked: boolean): string {
  const without = asked
    ? "Or pick “They aren't in this file” to add them without ratings."
    : 'Or empty that column to add the wines without ratings, then rate them in Decanti.'
  return `We couldn't read the ratings in that file, such as “${example}”. Use numbers out of 5, 10 or 100, or write scores out of 20 like 18/20. ${without}`
}

/** Which wines are saved as Red for want of anything better, by name (#998). Null when there are none. */
export function unknownTypesMessage(names: readonly string[]): string | null {
  if (names.length === 0) return null
  const shown = names.slice(0, 3).map((name) => cut(name, 48))
  if (names.length === 1) return `1 wine of unknown type will be saved as Red: ${shown[0]}. After importing, open it and tap Edit.`
  const last = names.length > 3 ? `${(names.length - 3).toLocaleString()} more` : shown.pop()
  return `${names.length.toLocaleString()} wines of unknown type will be saved as Red: ${shown.join(', ')} and ${last}. After importing, open one and tap Edit.`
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
  const filled = rows.filter((r) => r.some((cell) => cell.trim() !== ''))
  return isPlainList(filled) ? filled.map((r) => [r.join(delimiter)]) : filled
}

/** A list of names under the one title "Wine": a comma in "Margaux, 2015" is part of the name, unless ratings follow it. */
function isPlainList(rows: string[][]): boolean {
  const [titles, ...body] = rows
  return (
    titles?.length === 1 &&
    findColumns(titles).name != null &&
    body.some((row) => row.length > 1) &&
    !body.slice(0, 4).some((row) => findColumns(row).name != null) &&
    guessColumns(titles, body, { name: 0 }).rating == null
  )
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
  const plain = plainRatings(ratings.map((rating) => readRating(rating)))
  const vivinoScale = plain.filter(({ low, high }) => (low + high) / 2 > 5).length * 2 <= plain.length
  // Enough alone: Vivino's "Scan/Review Location", and CellarTracker's record numbers.
  if (has('Scan/Review Location') && vivinoScale) return 'vivino'
  if (has('iWine') || has('iNote')) return 'cellartracker'
  // For an export with columns removed: two titles that belong together.
  if (has('Your rating') && (has('Regional wine style') || has('Scan date')) && vivinoScale) return 'vivino'
  // On 100 points, everything up to 50 is the lowest score there is. A file with
  // nothing above 10 is far more likely someone's own list out of 10.
  const outOfTen = plain.length > 0 && plain.every(({ high }) => high <= 10)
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

/** The same words without accents: "Puntuación" is "Puntuacion". */
function unaccented(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '')
}

function titleWords(title: string): string[] {
  return unaccented(title).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').match(/\p{L}+/gu) ?? []
}

/** A word that means ratings in Italian, French, German, Spanish or Portuguese. */
const FOREIGN_RATING_WORD =
  /^(?:punti|voto|voti|punteggio|valutazion[ei]|stelle|notation|etoiles|evaluation|punkte|punktzahl|bewertung(?:en)?|wertung|sterne|puntos|puntuacion(?:es)?|calificacion(?:es)?|valoracion(?:es)?|estrellas|pontos|pontuacao|avaliacao|classificacao|estrelas)$/i
/** "Note" is a rating in French and German, "Nota" in Italian, Spanish and Portuguese. Both also mean a note. */
const NOTE_OR_RATING = /^(?:notes?|notas?|noten)$/i
/** What may stand beside one of those in a title that can still mean ratings: "Ma note", "Meine Note". */
const MINE = /^(?:my|mine|mio|mia|il|la|mi|mon|ma|mes|meine?|meu|minha)$/i

/** One word of a title that means ratings. Whole words: "Duration", "Market value" and "Remarks" aren't ratings. */
const RATING_WORD =
  /^(?:my)?(?:stars?|starred|rat|rates?|rated|scor\p{L}*|points?|pointage|pts?|grad(?:es?|ed|ing)|mark(?:s|ed|ing)?|lik(?:es?|ed|ing|e?ability))$|(?:ratings?|scores?|points|stars)$/iu
const NAME_WORDS = /wine|name|label|bottle|title|cuvee/

/** A score as people type it: 4, 4.5, 8,5, 92, or a range like 90-92. */
function isScoreLike(value: string): boolean {
  return /^\d{1,3}(?:[.,]\d+)?(?:\s*[-–]\s*\d{1,3})?$/.test(value)
}

/** The same with a word or a plus after it: "4 stars", "92 points", "90+". */
const SCORE_WITH_UNIT = /^\d{1,3}(?:[.,]\d+)?(?:\s*[-–]\s*\d{1,3})?\s*(?:\+|(?:stars?|points?|pts?)\.?)$/i

/** The numbers of a cell that looks like a rating, or null. */
function scoresIn(value: string, asterisks: boolean): number[] | null {
  if (isScoreLike(value) || SCORE_WITH_UNIT.test(value)) return numbersIn(value)
  const reading = readRating(value, asterisks)
  return reading.kind === 'own' ? [reading.score] : null
}

/** "1-5" or "0-100": nobody scores a wine that way, so it is a title. */
const SCALE_RANGE = /^[01]\s*[-–—]\s*(?:5|10|20|100)$/

/** A cell that can only be a rating, so a row holding one isn't the row of titles. */
function isRatingCell(value: string): boolean {
  if (SCALE_RANGE.test(value)) return false
  return isScoreLike(value) || starCount(value) != null || /^\d+(?:[.,]\d+)?\s*(?:\/|out of)\s*\d+$/i.test(value)
}

type FirstRow = 'wine' | 'titles' | 'unclear'

/**
 * What a first row without any title we know is, going by its rating cell.
 * "92 points", "90+", "A-", or none yet: a wine. "5 star rating" and "2026":
 * titles. A number that is also a scale, with words ("10 pt", "5 stars",
 * "10 = best"), could be either.
 */
function firstRowIs(value: string): FirstRow {
  if (!value || isRatingCell(value) || NO_RATING.test(value) || ASTERISKS.test(value) || /^[a-f][+-]$/i.test(value)) return 'wine'
  if (!/^\d/.test(value) || /^(?:19|20)\d\d$|^\d+(?:st|nd|rd|th)\b|\b(?:rat(?:e|ed|ings?)|scores?|scale|grades?)\b/i.test(value)) return 'titles'
  if (readRating(value).kind === 'own') return 'wine'
  return numbersIn(value).some(isScale) || /=|\d[\s-]*point\b/i.test(value) ? 'unclear' : 'wine'
}

const SCALE_WORDS: Record<string, string> = { five: '5', ten: '10', twenty: '20', hundred: '100' }
/** "Out of 20", "Mine /10", "Rating (1-5)", "Points (100)", "20-point score". */
const TITLE_SCALE =
  /(?:out of|\b(?:sur|su|von|sobre)\b|(?:^|[^\d\s/])\s*\/)\s*(\d+)(?!\d|[.,/]\d)|(?:^|[^\d/.-])[01]\s*(?:[-–—]|to)\s*(5|10|20|100)(?!\d|[.,/-]\d)|\((5|10|20|100)\)|\b(5|10|20|100)[\s-]*(?:(?:stars?|points?|pts?)\b|\*)/gi
/** "Rating/2026", "Rating (FY/24)", "Score w/5 friends": the slash isn't "out of". "/20" and "/50" are. */
const NOT_OUT_OF = /\b(?:fy|w)\s*\/|\/\s*(?=(?:(?:19|20)\d\d|1[5-9]|2[1-9])(?!\d))/gi

/** A title's scales are found in this. */
function scaleText(title: string): string {
  return title
    .replace(/\btwenty[\s-]five\b/gi, '25')
    .replace(/\b(?:five|ten|twenty|(?:a |one )?hundred)\b/gi, (word) => SCALE_WORDS[word.toLowerCase().split(' ').pop()!])
    .replace(NOT_OUT_OF, ' ')
}

/** The scale a rating column's title names, or null when it names none, or two. */
function titleScale(title: string): number | null {
  const named = new Set([...scaleText(title).matchAll(TITLE_SCALE)].map(([, ...groups]) => Number(groups.find(Boolean))))
  return named.size === 1 ? [...named][0] : null
}

function isScale(value: number | null): value is Scale {
  return value === 5 || value === 10 || value === 20 || value === 100
}

/**
 * Whether a title suggests ratings: "Stars", "My points", or nothing but a scale
 * ("Out of 10", "Mine /10"). "Body (1-5)" and "Oak (5 points)" have a scale, but
 * of something else.
 */
function isRatingTitle(title: string): boolean {
  if (isRatingCell(title)) return false
  const others = wordsBesideScale(title)
  if (others.some((word) => RATING_WORD.test(word) || FOREIGN_RATING_WORD.test(word))) return true
  return titleScale(title) != null && others.every((word) => /^(?:my|mine)$/i.test(word))
}

function wordsBesideScale(title: string): string[] {
  // (The letter before "/10" belongs to its word.) A scale's own "points" or "stars" doesn't say what is scored.
  return titleWords(scaleText(title).replace(TITLE_SCALE, (scale) => (/^\p{L}(?=\s*\/)/u.exec(scale)?.[0] ?? '') + ' '))
}

/** "Note", "Nota", "Note /20": ratings only when the cells are scores. */
function isNoteOrRatingTitle(title: string): boolean {
  const words = wordsBesideScale(title)
  return words.some((word) => NOTE_OR_RATING.test(word)) && words.every((word) => NOTE_OR_RATING.test(word) || MINE.test(word))
}

/** Never a rating, whatever else the title says: "Quantity", "WineID", "Rating count", "ExchangeRate". */
const COUNT_WORD = /^(?:(?:wine|bottle|item|record|user)?ids?|qty|quantit\p{L}*|quantidade|counts?|anzahl|menge|cantidad|exchange)$/iu
/** The same, unless the title also has a rating word ("Bottle score"). */
const STORAGE_WORD =
  /^(?:bottles|cases?|units?|pcs|stock|inventory|pending|remaining|bins?|shelf|shelves|rack|row|slot|sizes?|volumes?|vol|ml|cl|abv|alcohol|barcode|sku|upc|ean|index)$/iu

/** A title that says the column is an ID, or counts or stores bottles, so its numbers aren't ratings (#982). */
function isCountTitle(title: string): boolean {
  if (/^i(?:wine|note)$|(?:number|no\.?|#) of (?:ratings|scores|reviews|votes|likes)\b/i.test(title)) return true
  // "Nombre de notes", "Numero di voti".
  if (/\b(?:numero|nombre) (?:de |di |d['’] ?)(?:notes|votes|voti|valutazioni|puntuaciones|calificaciones|avaliacoes|pontuacoes)\b/i.test(unaccented(title))) return true
  const words = title.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').match(/\p{L}+/gu) ?? []
  if (words.some((word) => COUNT_WORD.test(word))) return true
  if (isRatingTitle(title)) return false
  return words.some((word) => STORAGE_WORD.test(word)) || (titleScale(title) == null && /#|^n[°º]/i.test(title))
}

/** Money, or bottles counted in another language: such a column is asked about at most, never filled in (#982). */
const MONEY_OR_QUANTITY_WORD =
  /^(?:price|cost|value|valuation|paid|worth|msrp|amount|total|eur|usd|gbp|chf|prix|valeur|prezzo|valore|costo|preis|wert|kosten|precio|valor|coste|preco|custo|bottiglie|bouteilles|flaschen|botellas|garrafas|stuck)$/i

/** Bottles, counted: "TotalQuantity", "Bottles", "Anzahl Flaschen", "Qté". */
const BOTTLE_COUNT_WORD =
  /^(?:(?:total)?(?:qty|quantit\p{L}*|bottles)|qt[ead]|quantidades?|anzahl|menge|cantidad(?:es)?|bottiglie|bouteilles|flaschen|botellas|garrafas|stuck)$/iu
/** The size of the bottles that are counted, as in "Quantity (750ml)". */
const BOTTLE_SIZE = /(^|[^\p{L}\p{N}])\d+(?:[.,]\d+)?\s*(?:ml|cl|l)(?![\p{L}\p{N}])/giu
/** With one of those, the column holds something else: "Number of bottles rated", "Anzahl Bewertungen", "Bottles cost", "Bottles bin". */
const NOT_BOTTLE_COUNT_WORD =
  /^(?:ids?|reviews?|votes?|ratings?|voti|votos|bins?|racks?|shelf|shelves|locations?|sizes?|volumes?|ml|cl|prices?|cost|value|paid|eur|usd|gbp|chf|prix|valeur|prezzo|valore|costo|preis|wert|kosten|precio|valor|coste|preco|custo)$/i

/** A title that says the column is how many bottles there are (#998). */
function isBottleCountTitle(title: string): boolean {
  const words = titleWords(title.replace(BOTTLE_SIZE, '$1 '))
  if (/[$€£¥]/.test(title) || isRatingTitle(title)) return false
  if (words.some((word) => NOT_BOTTLE_COUNT_WORD.test(word) || NOTE_OR_RATING.test(word))) return false
  return words.some((word) => BOTTLE_COUNT_WORD.test(word)) || /\b(?:bottle|cellar) count\b/i.test(words.join(' '))
}

/** "3", "2.0", "x6", "12 bottles". Not "750 ml". */
function isSomeBottles(cell: string): boolean {
  const match = /^x?\s*(\d+(?:[.,]\d+)?)\s*(\p{L}*)\.?$/iu.exec(cell)
  return match != null && Number(match[1].replace(',', '.')) > 0 && !/^(?:ml|cl|l|lit(?:er|re)s?)$/i.test(match[2])
}

function isMoneyOrQuantityTitle(title: string): boolean {
  return !isRatingTitle(title) && (/[$€£¥]/.test(title) || titleWords(title).some((word) => MONEY_OR_QUANTITY_WORD.test(word)))
}

/** The person speaking of their own: "my", and "our" in each language. */
const FIRST_PERSON =
  /^(?:my|mine|your|mio|mia|miei|mie|mon|ma|mes|mi|mis|meine?|meu|minha|ours?|nostr[oaie]|notre|nos|nuestr[oa]s?|unsere?|noss[oa]s?)$/i
const OTHERS_WORD =
  /^(?:critics?|critiques?|critic[ao]|kritik(?:er)?|experts?|community|comunita|communaute|comunidade?|average|avg|mean|moyen(?:ne)?|medi[ao]|promedio|durchschnitt\p{L}*|parker|suckling|galloni|jancis|advocate|spectator|vinous|enthusiast|decanter|vivino|cellartracker)$/iu
/** Critics and sites by their initials. In capitals only: "we" and "ct" are words. */
const OTHERS_INITIALS = /^(?:RP|WA|WS|WE|JS|JR|BH|JH|IWC|CT)$/
/** CellarTracker's own titles for its community's scores and likes. */
const OTHERS_TITLE = /^(?:cscore|likevotes|likepercent)$/

/**
 * Somebody else's score, going by the title: "Critic score", "Voto medio", "WS points". Never read as the
 * person's own and never asked about, only theirs to pick (#996). "My average rating" is their own.
 */
function isOthersScoreTitle(title: string): boolean {
  // Here only, capitals before a capitalised word are one of their own: "CTScore" is "CT Score".
  const split = unaccented(title).replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
  // As written too: "CellarTracker" is one word, "AvgRating" two.
  const words = [...titleWords(split), ...(unaccented(title).match(/\p{L}+/gu) ?? [])]
  if (words.some((word) => FIRST_PERSON.test(word))) return false
  return OTHERS_TITLE.test(headerKey(title)) || words.some((word) => OTHERS_WORD.test(word) || OTHERS_INITIALS.test(word))
}

/** The cell says what it is out of: "18/20", "4 stars", "★★★★". */
function statesScale(value: string, asterisks: boolean): boolean {
  return readRating(value, asterisks).kind === 'own' || /^\d{1,3}(?:[.,]\d+)?\s*stars?\.?$/i.test(value)
}

const LETTER_GRADE = /^[a-f][+−-]?$/i
/** With `isOthersScoreTitle`: a title about the rating rather than the rating itself, or about somebody else's. */
const NOT_THEIR_RATING = /\b(?:critic|community|average|avg|date|by|comments?|notes?)\b/i

/**
 * A column of the person's own ratings that we can't read, going by its title ("My grade") or its cells
 * ("A-", "B+"), and its first such cell. A file that has one isn't a file without ratings (#939).
 */
function unreadColumn(header: string[], body: string[][], taken: Set<number>): { index: number; example: string } | null {
  const rows = body.slice(0, 300)
  const width = Math.max(header.length, ...rows.map((row) => row.length))
  for (let index = 0; index < width; index++) {
    const title = clean(header[index])
    if (taken.has(index) || isCountTitle(title) || isOthersScoreTitle(title) || NOT_THEIR_RATING.test(title)) continue
    const values = rows.map((row) => clean(row[index])).filter(Boolean)
    const asterisks = areAsterisks(values)
    const unread = values.filter((value) => readRating(value, asterisks).kind === 'unreadable' && !parseImportDate(value))
    if (unread.length === 0) continue
    // Grades have a plus or a minus somewhere; "A" and "B" alone could be anything.
    const grades = values.every((value) => LETTER_GRADE.test(value)) && values.some((value) => value.length > 1)
    // Under a title in another language, sentences are tasting notes, not ratings we failed to read.
    const prose =
      titleWords(title).some((word) => FOREIGN_RATING_WORD.test(word)) &&
      unread.filter((value) => value.split(' ').length > 3).length * 2 > unread.length
    if ((isRatingTitle(title) && !prose) || grades) return { index, example: unread[0] }
  }
  return null
}

interface ColumnStats {
  index: number
  key: string
  countTitle: boolean
  ratingTitle: boolean
  /** Money or a quantity: never filled in as the rating. */
  barred: boolean
  /** Somebody else's scores: never filled in, and no reason to ask. */
  others: boolean
  /** The cells say what they are out of. */
  stated: boolean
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
  // In a list without titles, "NR" over the ratings is the first wine's.
  const titled = Object.keys(findColumns(header)).length > 0
  const stats: ColumnStats[] = []
  for (let index = 0; index < width; index++) {
    if (skip.has(index)) continue
    const values = rows.map((row) => clean(row[index])).filter(Boolean)
    if (values.length === 0) continue
    const asterisks = areAsterisks(values)
    const scores = values.map((value) => scoresIn(value, asterisks)).filter((found) => found != null)
    const numbers = scores.flat()
    const title = clean(header[index])
    const written = values.filter((value) => !NO_RATING.test(value) && value !== '0')
    const stated = written.length > 0 && written.filter((value) => statesScale(value, asterisks)).length >= written.length * 0.8
    const years = numbers.length > 0 && numbers.every((n) => Number.isInteger(n) && n >= 1900 && n <= 2100)
    const money = values.some((v) => /[$€£¥]/.test(v))
    const highest = numbers.length ? Math.max(...numbers) : 0
    const allScores =
      !years && !money && highest > 0 && highest <= 100 && written.every((value) => scoresIn(value, asterisks) != null)
    const averageLength = values.reduce((sum, v) => sum + v.length, 0) / values.length
    stats.push({
      index,
      key: headerKey(header[index] ?? ''),
      countTitle: isCountTitle(title) && (titled || !NO_RATING.test(title)),
      ratingTitle: isRatingTitle(title) || (allScores && isNoteOrRatingTitle(title)),
      barred: isMoneyOrQuantityTitle(title),
      // In a list without titles, "92/100 WS" over the ratings is the first wine's.
      others: isOthersScoreTitle(title) && (titled || (firstRowIs(title) === 'titles' && readRating(title).kind !== 'own')),
      stated,
      fill: values.length / rows.length,
      scoreShare: scores.length / values.length,
      highest,
      years,
      money,
      nameWeight: averageLength * (new Set(values.map((v) => v.toLowerCase())).size / values.length),
    })
  }
  return stats
}

/** Numbers that could be somebody's scores, whatever the title says. */
function looksLikeScores(c: ColumnStats): boolean {
  return !c.countTitle && c.scoreShare >= 0.8 && !c.years && !c.money && c.highest > 0 && c.highest <= 100
}

/** Somebody else's scores to name as not used: a number here and there is enough. */
function hasOthersScores(c: ColumnStats): boolean {
  return c.others && c.scoreShare > 0 && !c.countTitle && !c.years && !c.money && c.highest <= 100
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

interface ColumnGuess {
  name: number | null
  rating: number | null
  /** Both are settled; `nameSure` says it of the wine column alone. */
  sure: boolean
  nameSure: boolean
  nameGuessed: boolean
  ratingGuessed: boolean
  /** Guessed, but its cells state a scale or stars: it stays filled in. */
  ratingStated: boolean
  /** Numbers that could be ratings, under a title that doesn't say so: ask, with no rating picked. */
  askRating?: true
}

/**
 * Work out the wine and rating columns from what's in them, for files whose
 * titles we don't recognise. A rating column is mostly numbers no higher than
 * 100 that aren't years or prices; the wine column is the longest, most varied
 * text. Titles that hint at either (Stars, Bottle…) break ties. A rating column
 * whose title doesn't suggest ratings is never sure: numbers may be a quantity,
 * and in a file with titles it isn't filled in. One titled as an ID or a
 * quantity is never suggested, nor is one of somebody else's scores (#996).
 */
export function guessColumns(
  header: string[],
  body: string[][],
  known: { name?: number; rating?: number; taken?: number[]; anyones?: boolean } = {},
): ColumnGuess {
  const taken = new Set(known.taken ?? [])
  if (known.name != null) taken.add(known.name)
  if (known.rating != null) taken.add(known.rating)
  // With `anyones`, no column is set aside as somebody else's.
  const stats = columnStats(header, body, taken).map((c) => (known.anyones ? { ...c, others: false } : c))

  let rating = { item: known.rating ?? null, sure: known.rating != null }
  if (known.rating == null) {
    const candidates = stats.filter((c) => !c.others && c.fill >= 0.2 && looksLikeScores(c))
    // A ratings title says more than a stated scale.
    const titled = candidates.some((c) => c.ratingTitle)
    rating = pick(candidates.map((c) => ({ item: c.index, strong: titled ? c.ratingTitle : c.stated && !c.barred, weight: c.fill })))
    // Few or odd ratings under a title that says so: ask, rather than say there are none.
    const named = stats.find((c) => c.ratingTitle && !c.others && !c.countTitle && !c.years && !c.money && c.scoreShare > 0)
    if (rating.item == null && named) rating = { item: named.index, sure: false }
  }
  const chosen = stats.find((c) => c.index === rating.item)
  const ratingGuessed = known.rating == null && rating.item != null && !chosen?.ratingTitle
  const ratingStated = ratingGuessed && chosen?.stated === true && !chosen.barred
  if (ratingGuessed) rating.sure = false
  let name = { item: known.name ?? null, sure: known.name != null }
  if (known.name == null) {
    name = pick(
      stats
        .filter((c) => c.index !== rating.item && c.fill >= 0.5 && c.scoreShare <= 0.2 && c.nameWeight >= 3)
        .map((c) => ({ item: c.index, strong: NAME_WORDS.test(c.key), weight: c.nameWeight })),
    )
  }
  const nameGuessed = known.name == null && name.item != null && !NAME_WORDS.test(headerKey(header[name.item] ?? ''))
  return { name: name.item, rating: rating.item, sure: name.sure && rating.sure, nameSure: name.sure, nameGuessed, ratingGuessed, ratingStated }
}

function columnLetter(index: number): string {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label
  }
  return label
}

function columnChoice(
  header: string[],
  body: string[][],
  { name, rating, nameGuessed, ratingGuessed }: Omit<ColumnGuess, 'sure' | 'nameSure' | 'ratingStated'>,
  firstRow: (rating: RatingColumn) => FirstRow,
): ColumnChoice {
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
  const firstRowUnclear = labels.map((_, i) => firstRow(i) === 'unclear')
  return {
    labels, examples, name, rating: rating ?? 'none', nameGuessed, ratingGuessed, firstRowUnclear,
    firstRowUnclearWithout: firstRow('none') === 'unclear',
  }
}

// ── Values ──────────────────────────────────────────────────────────────────

function clean(value: string | undefined): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return /^(unknown|n\/a|na|none|null|-)$/i.test(text) ? '' : text.slice(0, MAX_FIELD)
}

function numbersIn(value: string): number[] {
  return (value.replace(/,(\d)/g, '.$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
}

type Scale = 5 | 10 | 20 | 100

/** What a rating cell says. */
type RatingReading =
  /** No rating: empty, 0, "NR". */
  | { kind: 'none' }
  /** A score that names its own scale: "18/20", "★★★★☆". */
  | { kind: 'own'; score: number; outOf: Scale }
  /** A number, or a range like 90-92, on the file's scale. */
  | { kind: 'plain'; low: number; high: number }
  /** Something is there, but not a score we can be sure of. */
  | { kind: 'unreadable' }

const NO_RATING = /^(?:[-–—?]+|nr|n\/a|not rated|unrated)$/i
const NUMBER = '(\\d+(?:\\.\\d+)?)'
const RANGE_TO = '\\s*(?:[-–—]|to)\\s*'
const PLAIN_RATING = new RegExp(`^(\\D*)${NUMBER}(?:${RANGE_TO}${NUMBER})?\\D*$`, 'i')
/** "9/10", "4 stars out of 5", "90-92/100", "8/10-9/10". */
const FRACTION = new RegExp(
  `^(\\D*)${NUMBER}(?:(?:\\s*\\/\\s*${NUMBER})?${RANGE_TO}${NUMBER})?[^\\d/]*?(?:\\/|out of)\\s*${NUMBER}(.*)$`,
  'i',
)
/** "4-Mar" and "May 4": what a spreadsheet makes of 3/4. */
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_DATE = new RegExp(`\\d(?:st|nd|rd|th)?[\\s./-]*${MONTH}\\b|\\b${MONTH}[\\s./-]*\\d`, 'i')

/** Stars out of 5 written as symbols ("★★★½☆"), or null. */
function starCount(value: string): number | null {
  const text = value.replace(/[\s\uFE0F]/g, '')
  const match = /^((?:★|⭐|🌟)+)(½?)(☆*)$/u.exec(text)
  if (!match || [...text].length > 5) return null
  return [...match[1]].length + (match[2] ? 0.5 : 0)
}

const ASTERISKS = /^\*{1,5}$/

/** Every rating of a column is written as 1 to 5 asterisks; cells without a rating don't count. */
function areAsterisks(cells: string[]): boolean {
  const written = cells.filter((cell) => cell && !NO_RATING.test(cell) && cell !== '0')
  return written.length > 0 && written.every((cell) => ASTERISKS.test(cell))
}

const QUARTERS: Record<string, string> = { '¼': '.25', '½': '.5', '¾': '.75' }
/** "3⅓", or "3.5½": part of the number is a sign we don't read. */
const ODD_FRACTION = /\d\s*[¼½¾⅐-⅞]/

/** `asterisks`: the whole column is written that way, so "****" is 4 stars and not a mark. */
function readRating(raw: string, asterisks = false): RatingReading {
  const unreadable: RatingReading = { kind: 'unreadable' }
  const text = raw
    .trim()
    .replace(/,(\d)/g, '.$1')
    .replace(/(^|[^\d.])(\d+)\s*([¼½¾])/g, (_, before, whole, quarter) => before + whole + QUARTERS[quarter])
  if (!text || NO_RATING.test(text)) return { kind: 'none' }
  if (ODD_FRACTION.test(text)) return unreadable
  const stars = starCount(text) ?? (asterisks && ASTERISKS.test(text) ? text.length : null)
  if (stars != null) return { kind: 'own', score: stars, outOf: 5 }
  if (MONTH_DATE.test(text)) return unreadable

  const fraction = FRACTION.exec(text)
  if (fraction) {
    const [, before, first, firstOutOf, second, last, after] = fraction
    const outOf = Number(last)
    // More of a date ("5/10/2026"), of a range or a second score follows. A year or a remark may.
    const goesOn = /^\s*[/.]\s*\d|^[-–—]\d|^\s*(?:[-–—]|to)\s*\d{1,3}(?!\d)|\d\s*(?:\/|out of)/i.test(after)
    if (startsMidNumber(before) || goesOn || (firstOutOf && Number(firstOutOf) !== outOf)) return unreadable
    if (outOf !== 5 && outOf !== 10 && outOf !== 20 && outOf !== 100) return unreadable
    const low = Number(first)
    const high = Number(second ?? first)
    if (low > outOf || high > outOf) return unreadable
    return low + high === 0 ? { kind: 'none' } : { kind: 'own', score: (low + high) / 2, outOf }
  }

  const plain = PLAIN_RATING.exec(text)
  if (!plain || startsMidNumber(plain[1])) return unreadable
  const low = Number(plain[2])
  const high = Number(plain[3] ?? plain[2])
  if (low + high === 0) return { kind: 'none' }
  return { kind: 'plain', low: Math.min(low, high), high: Math.max(low, high) }
}

/** The text before a number ends in a minus sign or a decimal point: "-5", ".5". */
function startsMidNumber(before: string): boolean {
  return /(?:^|[^\p{L}])[.,]$|[-−]$/u.test(before)
}

function plainRatings(readings: RatingReading[]) {
  return readings.filter((reading) => reading.kind === 'plain')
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

/** The number a score stands for. A range like "90-92" counts as its middle. */
function ratingValue(score: string): number | null {
  const values = numbersIn(score).slice(0, 2)
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * A score on Decanti's 0–10 scale. Vivino rates out of 5. CellarTracker uses
 * 100 points, where 80 is "good" and 100 is perfect, so 80 → 6, 90 → 8, 100 → 10.
 */
function onDecantiScale(value: number, from: Scale): number {
  let score: number
  if (from === 5) score = value * 2
  else if (from === 10) score = value
  else if (from === 20) score = value / 2
  else score = (value - 50) / 5
  if (score <= 0) score = 0.25
  return snapScore(Math.min(10, score))
}

/**
 * Turn a rating into Decanti's scale, reading whatever number is in it. Only
 * CellarTracker's export is read this loosely: every rating in it is a number
 * out of 100. A fraction is read on its own scale.
 */
export function toDecantiScore(raw: string, scale: 5 | 10 | 100): number | null {
  const { score: written, outOf } = splitRating(raw)
  const value = ratingValue(written)
  if (value == null || !Number.isFinite(value) || value <= 0) return null
  return onDecantiScale(value, outOf ?? scale)
}

/**
 * The scale of a spreadsheet's plain numbers, or null when they don't settle it.
 * Most must fit, so one mistyped number never rescales the others. A fraction
 * out of 10 beside them means they aren't out of 5.
 */
function spreadsheetScale(readings: RatingReading[]): 5 | 10 | 100 | null {
  const plain = plainRatings(readings)
  if (plain.length === 0) return null
  if (plain.filter(({ low, high }) => low > 50 && high <= 100).length * 2 > plain.length) return 100
  const small = plain.filter(({ high }) => high <= 10)
  if (small.length * 2 < plain.length) return null
  const outOfTen = readings.some((reading) => reading.kind === 'own' && reading.outOf === 10)
  return !outOfTen && small.every(({ high }) => high <= 5) ? 5 : 10
}

/** A reading as a Decanti score, or null when it doesn't fit the file's scale. */
function readingScore(reading: RatingReading, scale: Scale | null): number | null {
  if (reading.kind === 'own') return onDecantiScale(reading.score, reading.outOf)
  if (reading.kind !== 'plain' || scale == null) return null
  const { low, high } = reading
  if (high > scale || (scale === 100 && low <= 50)) return null
  return onDecantiScale((low + high) / 2, scale)
}

function cut(text: string, longest: number): string {
  const letters = [...text]
  return letters.length > longest ? `${letters.slice(0, longest - 1).join('').trimEnd()}…` : text
}

/** A cell as quoted on screen: long ones are cut. */
function quoted(cell: string): string {
  return cut(cell, 24)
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

/** What a comma before three digits is, as in "24,125": the other prices of the column can tell. */
type PriceComma = 'thousands' | 'decimal' | 'unclear'

/** "24,125", which could be 24.125. */
const COMMA_THREE = /^[1-9]\d{0,2},\d{3}$/
/** Words that go with an amount of money. With any other ("see invoice 4,2", "13,5 % vol") it may not be one. */
const MONEY_WORD = /^(?:\p{Lu}{1,3}|eur|euros?|usd|gbp|chf|dollars?|kr|kč|zł|ft|lei|rs|ca|circa|about|approx|around|paid|only|price|cost|an?|per|each|ea|bottles?|btl|glass|for|the|on|sale|net|incl|tax|vat)$/iu

function isMoneyText(text: string): boolean {
  return !text.includes('%') && (text.match(/\p{L}+/gu) ?? []).every((word) => MONEY_WORD.test(word))
}

/**
 * Thousands, unless the column has prices with a clear decimal comma ("12,50").
 * Then one "24,125" among them is a decimal too, but not when anything else
 * points to thousands: a second such price, or a decimal point.
 */
function priceComma(prices: string[]): PriceComma {
  let decimal = false
  let point = false
  let threes = 0
  for (const price of prices) {
    const amount = priceParts(price)
    if (!amount || !isMoneyText(amount.before) || !isMoneyText(amount.after.replace(/\d.*$/, ''))) continue
    const { written } = amount
    if (COMMA_THREE.test(written)) threes++
    else if (/^\d+\.\d{1,2}$|,\d{3}\.\d+$|(?:,\d{3}){2,}$/.test(written)) point = true
    // 12,50 · 0,500 · 1.200,50 · 1 200,50
    else if (/^(?:\d+|\d{1,3}(?:[. '’]\d{3})+),\d+$/.test(written)) decimal = true
  }
  if (!decimal) return 'thousands'
  return point || threes > 1 ? 'unclear' : 'decimal'
}

/** An amount as written, thousands and decimals told apart. "1.200" could be either: null. */
function amountOf(written: string, comma: PriceComma): number | null {
  if (comma !== 'thousands' && COMMA_THREE.test(written)) {
    // Nobody writes 1.2 as "1,200": a last zero, or a single digit in front, is more like thousands.
    return comma === 'decimal' && /^\d{2,3},\d\d[1-9]$/.test(written) ? Number(written.replace(',', '.')) : null
  }
  // 1,200.00 · 1.200,50 and 1.200.000 · 1 200 and 1'200
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(written)) return Number(written.replace(/,/g, ''))
  if (/^[1-9]\d{0,2}(?:(?:\.\d{3})+,\d+|(?:\.\d{3}){2,})$/.test(written)) {
    return Number(written.replace(/\./g, '').replace(',', '.'))
  }
  if (/^[1-9]\d{0,2}(?:[ '’]\d{3})+(?:[.,]\d{1,2})?$/.test(written)) {
    return Number(written.replace(/[ '’]/g, '').replace(',', '.'))
  }
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(written)) return null
  return /^\d+(?:[.,]\d+)?$/.test(written) ? Number(written.replace(',', '.')) : null
}

const PRICE = /^(\D*)(\d+(?:[.,'’]\d+| \d{3}(?!\d))*)(.*)$/
/** The end of a range ("$15-20"), whose first number is the price. */
const PRICE_RANGE_END = /^\s*(?:[-–—]|to)\s*[^\d\s]{0,4}\s*\d[\d.,'’ ]*\D*$/i
/** "$1.2k": the number isn't the whole amount. */
const SHORTENED = /\d\s*(?:k|m|thousand|million)(?!\p{L})/iu
/** The number counted bottles or their size: "12 bottles", "750 ml". */
const NOT_MONEY = /^\s*(?:x|bottles?|btls?|ml|cl|l|lit(?:er|re)s?)\b/i

/** The one amount in a price cell and what is written around it, or null when it isn't one amount. */
function priceParts(raw: string): { before: string; written: string; after: string } | null {
  const match = PRICE.exec(raw)
  if (!match || SHORTENED.test(raw) || ODD_FRACTION.test(raw)) return null
  const [, before, written, after] = match
  if (startsMidNumber(before) || NOT_MONEY.test(after)) return null
  if (/\d/.test(after) && !PRICE_RANGE_END.test(after)) return null
  return { before, written, after }
}

/** `unread`: something is there, but not one amount we can be sure of. */
function parsePrice(raw: string, comma: PriceComma): { price: number | null; unread: boolean } {
  if (!raw || NO_RATING.test(raw)) return { price: null, unread: false }
  const unread = { price: null, unread: true }
  const amount = priceParts(raw)
  if (!amount) return unread
  const value = amountOf(amount.written, comma)
  if (value === 0) return { price: null, unread: false }
  if (value == null || value > 100000) return unread
  return { price: Math.round(value * 100) / 100, unread: false }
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

/** Colours in German and Portuguese. Whole words: a Weißherbst is a rosé. */
const COLOUR_CELL_WORDS: [string, WineType][] = [
  ['branco', 'White'],
  ['weiss', 'White'],
  ['weiß', 'White'],
  ['weisswein', 'White'],
  ['weißwein', 'White'],
  ['rotwein', 'Red'],
]

/** Port and sweet wine in German and Portuguese. They say more than a colour beside them: "Porto Branco". */
const FORTIFIED_CELL_WORDS = ['porto', 'portwein']
const DESSERT_CELL_WORDS = ['süßwein', 'süsswein', 'suesswein', 'susswein']

/** The Type and Color cells, which may be in another language (#998). Only there: in a name or a style these words say less. */
function cellWineType(text: string): WineType | undefined {
  const says = (words: string[]) => words.some((word) => containsPhrase(text, word))
  if (says(['schaumwein', 'espumoso'])) return 'Sparkling'
  const read = importWineType(text)
  if (read === 'Sparkling' || read === 'Fortified') return read
  if (says(FORTIFIED_CELL_WORDS)) return 'Fortified'
  if (says(DESSERT_CELL_WORDS)) return 'Dessert'
  return read ?? findPhrase(text, COLOUR_CELL_WORDS)?.[1]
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
  // One column can still be a list of wines, if its title says so (#939).
  const oneColumn = Math.max(...table.slice(0, 20).map((row) => row.length)) < 2
  const listed = table.slice(0, 5).some((row) => findColumns(row).name != null) || NAME_WORDS.test(headerKey(table[0][0]))
  if (oneColumn && !listed) return { ok: false, error: 'not_csv' }

  // Some exports put a title line above the header: use the first row with a name column.
  const headerIndex = Math.max(0, table.findIndex((row, i) => i < 5 && findColumns(row).name != null))
  let header = table[headerIndex]
  let columns: Columns = findColumns(header)
  let body = table.slice(headerIndex + 1)
  let guess: ColumnGuess | null = null
  /** The columns read as something else. A notes column that holds scores can still be the rating. */
  const takenBy = (read: Columns) => {
    const scores = columnStats(header, body, new Set()).filter(
      (c) => (c.index === read.note || c.index === read.review) && looksLikeScores(c) && (c.stated || isNoteOrRatingTitle(clean(header[c.index]))),
    )
    return Object.entries(read)
      .filter(([field, index]) => field !== 'name' && field !== 'rating' && !(read.rating == null && scores.some((c) => c.index === index)))
      .map(([, index]) => index as number)
  }
  if (columns.name == null || columns.rating == null) {
    const taken = takenBy(columns)
    guess = guessColumns(header, body, { name: columns.name, rating: columns.rating, taken })
  }
  // No header row at all: the first row already holds a wine, going by the cell where the rating is.
  const titled = Object.keys(columns).length > 0
  const guessedRating = guess?.rating
  const top = header
  // A list without titles: a column that looks like somebody else's may be a wine's own cells ("WS 92"), so the
  // first row is judged with no column set aside, and is a wine too if our own rating column has a score there (#996).
  const anyonesRating = titled ? null : guessColumns(header, body, { anyones: true }).rating
  const firstRow = (picked: RatingColumn | undefined): FirstRow => {
    if (headerIndex !== 0) return 'titles'
    const cells = [picked, titled ? guessedRating : anyonesRating].filter((rating) => typeof rating === 'number')
    // Nothing tells a wine from a title we don't know when no column has ratings.
    if (cells.length === 0) return titled ? 'titles' : 'unclear'
    const says = cells.map((rating) => {
      const first = clean(top[rating])
      if (titled) return isRatingCell(first) ? 'wine' : 'titles'
      return firstRowIs(first)
    })
    const own = titled || guessedRating == null ? '' : clean(top[guessedRating])
    if (own && firstRowIs(own) === 'wine') return 'wine'
    return says.includes('wine') ? 'wine' : says.includes('unclear') ? 'unclear' : 'titles'
  }
  const first = firstRow(options.columns?.rating)
  const answer = first === 'unclear' ? options.columns?.firstRow : first
  if (answer !== 'titles') {
    body = table
    header = []
    if (guess) guess = { ...guess, sure: false, ratingGuessed: columns.rating == null && guess.rating != null }
    // Never settled by us: the wine would be lost, or the titles saved as one.
    if (!answer && guess && options.columns) return { ok: false, error: 'pick_columns', choice: columnChoice(header, body, guess, firstRow) }
  } else if (guess?.ratingGuessed && !guess.ratingStated) {
    // In a file with titles, numbers alone don't fill the rating in (#982).
    guess = { ...guess, rating: null, ratingGuessed: false, sure: false, askRating: true }
  }
  /** The columns beside the ones read as something. */
  const otherColumns = (read: Columns) => columnStats(header, body, new Set([...takenBy(read), read.name ?? -1, read.rating ?? -1]))
  // Even a column with a number here and there is asked about, not dropped.
  if (guess && guess.rating == null && answer === 'titles' && otherColumns({ ...columns, name: guess.name ?? undefined }).some((c) => looksLikeScores(c) && !c.others)) {
    guess = { ...guess, askRating: true }
  }

  if (options.columns) {
    const { name, rating } = options.columns
    if (rating === 'none') delete columns.rating
    for (const field of Object.keys(columns) as Field[]) {
      if (columns[field] === name || columns[field] === rating) delete columns[field]
    }
    columns = { ...columns, name, rating: rating === 'none' ? undefined : rating }
  } else if (guess) {
    // Nothing that could be a wine name: asking wouldn't help.
    if (guess.name == null) return { ok: false, error: 'no_name_column' }
    // With no ratings the preview shows no wine, so a wine column that is only our guess is asked about.
    const settled = guess.rating == null ? !guess.askRating && first !== 'unclear' && guess.nameSure && !guess.nameGuessed : guess.sure
    if (!settled) {
      // Ratings we can't read, beside other numbers: that column is the one to start on.
      const unread = guess.askRating ? unreadColumn(header, body, new Set([...Object.values(columns), guess.name ?? -1])) : null
      return { ok: false, error: 'pick_columns', choice: columnChoice(header, body, unread ? { ...guess, rating: unread.index } : guess, firstRow) }
    }
    // A notes column read as the rating isn't the note as well.
    for (const field of Object.keys(columns) as Field[]) {
      if (columns[field] === guess.rating) delete columns[field]
    }
    columns = { ...columns, name: guess.name, rating: guess.rating ?? undefined }
  }
  const cell = (row: string[], field: Field) => {
    const index = columns[field]
    return index == null ? '' : clean(row[index])
  }
  const ratings = body.map((row) => cell(row, 'rating'))
  const app = detectImportSource(header, ratings)
  // No app names a scale in its title: someone who did has made the list their own, and means it.
  const statedScale = titleScale(clean(header[columns.rating ?? -1]))
  const source = statedScale == null ? app : 'spreadsheet'
  // In CellarTracker's export "Comments" counts other people's replies: it isn't a note.
  // A trimmed export may read as a spreadsheet: there, only a column of counts is dropped.
  if (columns.note != null && headerKey(header[columns.note] ?? '') === 'comments') {
    const trimmed = header.some((title) => ['mastervarietal', 'tastingdate'].includes(headerKey(title)))
    const counts = body.every((row) => /^\d*$/.test(cell(row, 'note')))
    if (app === 'cellartracker' || (trimmed && counts)) delete columns.note
  }
  const asterisks = areAsterisks(ratings)
  const readings = ratings.map((rating) => readRating(rating, asterisks))
  // No rating anywhere in the column that was read, or no such column.
  const blank = readings.every((reading) => reading.kind === 'none')
  if (blank && !options.columns) {
    const unread = unreadColumn(header, body, new Set(Object.values(columns)))
    if (unread) return { ok: false, error: 'unreadable_ratings', example: quoted(unread.example) }
  }
  let noRatings: ColumnChoice | null = null
  if (blank) {
    const choice = columnChoice(header, body, { name: columns.name ?? null, rating: null, nameGuessed: false, ratingGuessed: false }, firstRow)
    const unused = otherColumns(columns).filter((c) => looksLikeScores(c) || hasOthersScores(c)).map((c) => choice.labels[c.index])
    if (columns.rating == null) noRatings = { ...choice, unused }
    // Beside an empty ratings column, only worth offering when there is another one to pick.
    else if (choice.labels.length > 2) noRatings = { ...choice, unused, emptyColumn: choice.labels[columns.rating] }
  }
  // On a scale we don't know ("Out of 50") no plain number is read.
  const stated = isScale(statedScale) ? statedScale : null
  const scale = statedScale != null ? stated : source === 'vivino' ? 5 : spreadsheetScale(readings)
  const comma = priceComma(body.map((row) => cell(row, 'price')))
  const inCellar = cellarLookup(existing)
  const scoreOf = (index: number) =>
    source === 'cellartracker' ? toDecantiScore(ratings[index], 100) : readingScore(readings[index], scale)

  let invalid = 0
  let notesRemoved = 0
  // Wines with a rating we couldn't read. One that another row did rate isn't left out.
  const unreadableRatings = new Map<string, { draft: Pick<Wine, 'name' | 'winery' | 'vintage'>; example: string }>()
  const rated = new Set<string>()
  const unreadPriceIds = new Set<string>()
  const unknownTypeIds = new Set<string>()
  /** What the first row of a wine that says its type says, for a wine whose own row doesn't. */
  const saidTypes = new Map<string, WineType>()
  /** The same from a row whose rating couldn't be read: only when no other row says one. */
  const unreadTypes = new Map<string, WineType>()
  type Entry = { wine: Wine; tastings: { triedOn: string | null; score: number; notes: string }[]; notesRemoved: number }
  const byIdentity = new Map<string, Entry>()
  /** Wines with a row without a rating. The ones that aren't in `rated` or `unreadableRatings` too can go in unrated. */
  const withoutRating = new Map<string, Entry>()

  for (const [index, row] of body.entries()) {
    const rawName = cell(row, 'name')
    if (!rawName) {
      invalid++
      continue
    }
    const winery = cell(row, 'winery')
    const name = stripProducer(rawName, winery)
    const draft = {
      name: titleCaseIfShouting(name),
      winery: titleCaseIfShouting(winery),
      vintage: parseVintage(cell(row, 'vintage')),
    }
    const key = importIdentity(draft)
    const score = scoreOf(index)
    const style = cell(row, 'style')
    const varietalText = cell(row, 'varietal')
    const varietal =
      (varietalText ? { name: varietalText } : undefined) ?? findVarietal(style, name)
    const typeText = `${cell(row, 'type')} ${cell(row, 'color')}`
    const saidType =
      cellWineType(typeText) ??
      importWineType(style) ??
      guessWineType(name, varietal?.name, style) ??
      findVarietal(varietal?.name ?? '', name)?.type
    const unread = score == null && readings[index].kind !== 'none'
    const said = unread ? unreadTypes : saidTypes
    if (saidType && !said.has(key)) said.set(key, saidType)
    if (unread) {
      if (!unreadableRatings.has(key)) unreadableRatings.set(key, { draft, example: ratings[index] })
      continue
    }
    if (score != null) rated.add(key)
    const group = score == null ? withoutRating : byIdentity
    const type: WineType = saidType ?? 'Red'
    const region = joinRegion(
      [cell(row, 'appellation'), cell(row, 'subregion'), cell(row, 'region')],
      cell(row, 'country'),
    )
    const triedOn = parseImportDate(cell(row, 'date'), now)

    const noteIndexes = [columns.review, columns.note].filter((i): i is number => i != null)
    let notes = [...new Set(noteIndexes.map((i) => (row[i] ?? '').trim()).filter(Boolean))]
      .join('\n\n')
      .slice(0, MAX_NOTES)
    const blocked = notes !== '' && containsBlockedPhrase(notes)
    if (blocked) {
      notes = ''
      if (score != null) notesRemoved++
    }

    const tasting = { triedOn, score: score ?? 0, notes }
    const known = group.get(key)
    if (known) {
      known.tastings.push(tasting)
      if (blocked) known.notesRemoved++
      continue
    }
    if (score != null && byIdentity.size >= MAX_IMPORT_WINES) continue

    const { price, unread: priceUnread } = parsePrice(cell(row, 'price'), comma)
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
      ratingEnjoyment: tasting.score,
      ratingValue: null,
      ratingScale: 10,
      ratingBuyAgain: null,
      rating: tasting.score,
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
    if (priceUnread) unreadPriceIds.add(wine.id)
    if (!saidType) unknownTypeIds.add(wine.id)
    group.set(key, { wine, tastings: [tasting], notesRemoved: Number(blocked) })
  }

  for (const [key, { wine }] of [...byIdentity, ...withoutRating]) {
    const type = saidTypes.get(key) ?? unreadTypes.get(key)
    if (!type || !unknownTypeIds.delete(wine.id)) continue
    wine.type = type
    wine.taste = lookupTaste(wine.varietal, wine.name, type).taste
  }

  let duplicates = 0
  const nowMs = now.getTime()
  /** The wines the cellar doesn't have. */
  const newWines = (entries: Entry[]): Wine[] => {
    const added: Wine[] = []
    for (const { wine, tastings } of entries) {
      if (inCellar(wine)) {
        duplicates++
        continue
      }
      // Oldest tasting first; the latest rating is the one that counts.
      const sorted = [...tastings].sort((a, b) => (a.triedOn ?? '9999').localeCompare(b.triedOn ?? '9999'))
      const latest = [...sorted].reverse().find((t) => t.triedOn) ?? sorted[sorted.length - 1]
      const first = sorted[0]
      const notes = [...new Set(sorted.map((t) => t.notes).filter(Boolean))].join('\n\n').slice(0, MAX_NOTES)
      const firstDate = first.triedOn ? new Date(`${first.triedOn}T12:00:00`).getTime() : NaN
      added.push({
        ...wine,
        ratingEnjoyment: latest.score,
        rating: latest.score,
        notes,
        triedOn: first.triedOn,
        pours: sorted.slice(1, 51).map((t) => ({ triedOn: t.triedOn })),
        // Dated wines sort by when they were tasted; undated ones keep file order.
        addedAt: Number.isFinite(firstDate) ? Math.min(firstDate, nowMs) : nowMs - 1000 * (entries.length - added.length),
      })
    }
    return added
  }
  const wines = newWines([...byIdentity.values()])
  const unratedEntries = [...withoutRating].filter(([key]) => !rated.has(key) && !unreadableRatings.has(key)).map(([, entry]) => entry)
  const unrated = newWines(unratedEntries)
  // Rated wines have the room first.
  const unratedWines = unrated.slice(0, MAX_IMPORT_WINES - wines.length)
  const unratedIds = new Set(unratedWines.map((wine) => wine.id))

  const leftOut = [...unreadableRatings].filter(([key]) => !rated.has(key)).map(([, wine]) => wine)
  if (wines.length === 0 && duplicates === 0) {
    // Ratings that mostly can't be read are the problem to fix, not a reason to add the few without one.
    if (leftOut.length > 0 && leftOut.length >= unrated.length) {
      return { ok: false, error: 'unreadable_ratings', example: quoted(leftOut[0].example) }
    }
    if (unrated.length === 0) return { ok: false, error: 'no_wines' }
  }
  const unreadable = leftOut.filter(({ draft }) => !inCellar({ ...draft, id: '', status: 'tried' }))
  // Said only when a plain number was read on it.
  const plainRead = readings.some((reading) => reading.kind === 'plain' && readingScore(reading, scale) != null)
  return {
    ok: true,
    preview: {
      source,
      wines,
      unratedWines,
      noRatings,
      rows: body.length,
      unrated: unrated.length,
      unreadable: unreadable.length,
      unreadableExample: quoted(unreadable[0]?.example ?? ''),
      scale: source === 'spreadsheet' && plainRead ? scale : null,
      unreadPrices: [...wines, ...unratedWines].filter((wine) => unreadPriceIds.has(wine.id)).map((wine) => wine.id),
      unknownTypes: [...wines, ...unratedWines].filter((wine) => unknownTypeIds.has(wine.id)).map((wine) => wine.id),
      bottleCounts: header.some(
        (title, index) => index !== columns.name && index !== columns.rating && isBottleCountTitle(clean(title)) && body.some((row) => isSomeBottles(clean(row[index]))),
      ),
      duplicates,
      invalid,
      notesRemoved,
      unratedNotesRemoved: unratedEntries.reduce((sum, { wine, notesRemoved: removed }) => sum + (unratedIds.has(wine.id) ? removed : 0), 0),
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
 * Split an import for a free account: the best-rated wines that fit now, any
 * without a rating last, and the rest to keep until the account goes Pro.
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

/** Without a score yet: 0 is how the app stores that. */
export function isUnrated(wine: Pick<Wine, 'ratingEnjoyment'>): boolean {
  return !(wine.ratingEnjoyment > 0)
}

/** The best few, for the preview. */
export function topImportedWines(wines: Wine[], count = 3): Wine[] {
  return wines
    .filter((wine) => !isUnrated(wine))
    .sort((a, b) => b.ratingEnjoyment - a.ratingEnjoyment)
    .slice(0, count)
}
