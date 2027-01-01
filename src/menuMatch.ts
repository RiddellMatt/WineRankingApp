import type { RankingPreference, Wine, WineType } from './types'
import { REGIONS, VARIETALS } from './scanner'
import { containsPhrase, findPhrase, findRegion } from './textMatch'
import { compositeScore, wineEnjoyment } from './lib/ranking'
import { formatScoreAverage, formatScoreOutOf } from './lib/scoreScale'
import { formatMenuWineLine, normalizeMenuWineFields } from './lib/menuWineParse'
import { MAX_PAIR_RATIO, PRICE, THOUSANDS, looksLikeYear, priceValue } from './lib/menuPrice'
import {
  foldText,
  isFormatOnly,
  isHeadingOnly,
  isHouseWine,
  isKindOfWine,
  isListTitle,
  menuHeading,
  type MenuHeading,
  runsIntoNextColumn,
  saysCountry,
  saysFoodOrFlight,
  saysNotice,
  saysOtherDrink,
  saysWine,
  withoutProducerWords,
} from './lib/menuWords'
import { headingType, lineDisputes, type HeadingType } from './lib/menuWineType'
import { sameBottleFinder } from './lib/sameBottle'
import { reportScanError } from './lib/scanErrorReport'
import { quizFit, type TastePrior } from './lib/tasteQuiz'
import { menuScoreWords } from './lib/wishlist'

export interface ParsedMenuWine {
  vintage: string
  name: string
  winery?: string
  price: string | null
  /** The menu's blurb. A `scan-menu` from before #932 sends null when there is none. */
  description?: string | null
  /** Grape and region, when the AI scan read them. An older `scan-menu` sends neither (#537). */
  varietal?: string | null
  region?: string | null
  /** From the AI scan, or the heading above the wine in the basic one. Null or missing: not known. */
  type?: string | null
  /** The basic scan's heading and the wine's own line disagree, so the type isn't known. */
  unsure?: boolean
}

export interface MenuMatch {
  line: string
  winery?: string
  wineName?: string
  vintage?: string
  description?: string
  price: string | null
  score: number
  reasons: string[]
  /** The bottle in the cellar this wine is. The whole card speaks about this one. */
  cellarWine?: Wine
  /** That bottle's vintage, when the menu has a different one. */
  cellarVintage?: number
  /** The menu's vintage, when the cellar only has others of this wine. */
  newVintage?: number
  /** The wine as the scan read it, so the same results can be scored again. */
  scanned: ParsedMenuWine
  /** Neither the cellar nor the quiz says anything about this wine: `score` is a stand-in (#493). */
  fallback?: boolean
  /** The reason that only says there is nothing to go on, like "New territory for your cellar". Also in `reasons`. */
  standInReason?: string
  /** Ranking this wine failed (#936). It is shown from its own words; nothing may read `scanned` for it again. */
  unscored?: boolean
}

interface ParsedWine {
  /** A year, "NV", or empty when the menu prints none. */
  vintage: string
  name: string
  /** As printed. A glass and a bottle price are joined: "14 / 52". */
  price: string
  description: string[]
  /** What the heading above says it is: "White Wines", "Pinot Noir". */
  type?: WineType
  /** That heading and the line itself disagree. */
  unsure?: boolean
}

const FOOD_RE =
  /\b(octopus|calamari|shrimp|prawn|scallop|lobster|crab|oyster|salmon|tuna|halibut|cod|snapper|branzino|chicken|beef|pork|lamb|duck|venison|steak|burger|meatball|pasta|risotto|pizza|salad|soup|appetizer|entree|bruschetta|charcuterie board)s?\b/i

/** Wineries named after something on the food list. */
const FOOD_NAMED_WINERY_RE = /\b(oyster bay|billecart[- ]salmon|duck pond|salmon (?:run|creek))\b/gi

/** Wineries whose name starts with a number that isn't a bin number. */
const NUMBER_NAMED_WINERY_RE = /^(1000 stories|1865|337|900 grapes)\b/i

const VINTAGE = String.raw`(?:N\.?V\b\.?|MV\b|(?:19[5-9]\d|20\d{2})\b|’\d{2}(?![\p{L}\p{N}]))`

/** A run of leader dots, once found. NFKC turns a printed "…" into dots, so it can't come from the text. */
const LEADER = '…'

/** The letters OCR makes of leader dots ("oovn", "eee"), after some that were read as dots. */
const LEADER_NOISE = /…[\s.…]*((?:[aceinorsuvwxz]+[\s.…]+)+)(?=[$£€]?\d)/g

/** "1 200 €", "€1 200" and "2015 1 200" are one price. "14 52", "14 120 €" and "n° 4 120 €" are two numbers. */
const SPACED_THOUSANDS = [
  /(^|[^\d\s/] |(?:^|\s)\d{2,4} |\s{2})(\d) (\d{3}(?:[.,]\d{2})?\s?(?:[$£€]|EUR))/g,
  /([$£€]\s?)(\d) (\d{3})(?![\d.,]?\d)/g,
  /((?:19|20)\d{2}\s+|’\d{2}\s+)(\d) (\d{3})(?=\s*$)/g,
]

function joinSpacedThousands(line: string): string {
  return SPACED_THOUSANDS.reduce(
    (text, pattern) =>
      text.replace(pattern, (all, before: string, first: string, rest: string, at: number) =>
        NUMBERED_NAME_RE.test((text.slice(0, at) + before).trimEnd()) ? all : `${before}${first}${THOUSANDS}${rest}`,
      ),
    line,
  )
}

/**
 * The first pass over a line: leader dots become one mark, and a short year ('22)
 * gets a plain apostrophe, however it was read.
 */
function markLine(raw: string): string {
  const latest = (new Date().getFullYear() + 1) % 100
  const marked = raw
    // NFKC would turn this one into a space and a loose accent.
    .replace(/´/g, '’')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Leader dots, printed together or apart.
    .replace(/\.(?:\s*\.)+/g, LEADER)
    .replace(LEADER_NOISE, (all, noise: string) =>
      saysWine(noise) || /\b(?:cru|sec|reserve|verre|six)\b/.test(noise) ? all : `${LEADER} `,
    )
    // No word has three of the same letter in a row: "cccoeurevrrevvreeen".
    .replace(/(^|\s)\p{Ll}*(\p{Ll})\2\2\p{Ll}*(?=\s|$)/gu, '$1')
    // OCR can join the year to the name ("Duveau’20").
    .replace(/(^|\P{N})[‘’'´`′](\d{2})(?![\p{L}\p{N}])/gu, '$1 ’$2')
    // It also reads the apostrophe as "22 or *22. Those marks mean other things too, so only before a price.
    .replace(/(^|\P{N})["“”*]{1,2}(\d{2})(?![\p{L}\p{N}]|[.,]\d)(?=[\s.,…]*[$£€]?\s?\d)/gu, (all, before: string, year: string) =>
      Number(year) <= latest || Number(year) >= 80 ? `${before} ’${year}` : all,
    )
  return joinSpacedThousands(marked)
}

/**
 * Where a list prints short years, OCR can lose the apostrophe altogether:
 * "Bardin 21… 24". Leader dots or a printed dot after the 21 say it is the year.
 * With only a space, "12 18" is a glass and a bottle: never a vintage from that.
 */
function restoreShortYears(line: string): string {
  const latest = (new Date().getFullYear() + 1) % 100
  return line.replace(
    /(\p{L}[”"’'),]?\s+)(\d{2})(\s*…[\s.…]*|\.\s+)(?=[$£€]?\d{1,4}(?![\p{L}\d]))/gu,
    (all, before: string, year: string, gap: string, at: number) => {
      const isYear =
        Number(year) >= 5 &&
        Number(year) <= latest &&
        !NUMBERED_NAME_RE.test(line.slice(0, at + before.length).trimEnd())
      return isYear ? `${before}’${year}${gap}` : all
    },
  )
}

function cleanLine(marked: string): string {
  return marked
    // "13 | 60" is two prices; any other bar is a column rule or a separator.
    .replace(/(\d)\s*[|¦‖]\s*(?=[$£€]?\s?\d)/g, '$1 / ')
    .replace(/[|¦‖\\`~^*#@+=<>[\]{}]/g, ' ')
    .replace(/[^\p{L}\p{N}\s,.'‘’\-–—&()/$£€%]/gu, ' ')
    .replace(/[^\S\u202F]+/g, ' ')
    .trim()
}

function isMostlyGarbage(line: string): boolean {
  if (!line) return true
  const clean = (line.match(/[\p{L}\p{N}\s,.'‘’\-–—&()/$£€%]/gu) ?? []).length
  return clean / line.length < 0.65
}

function isFoodLine(line: string): boolean {
  return FOOD_RE.test(line.replace(FOOD_NAMED_WINERY_RE, ' '))
}

interface MenuVintage {
  value: string
  index: number
  length: number
}

/** Years, "NV" and short years ("’22"), in order. A year still to come is a bin number. */
function findVintages(text: string): MenuVintage[] {
  const thisYear = new Date().getFullYear()
  const found: MenuVintage[] = []
  for (const m of text.matchAll(new RegExp(String.raw`(^|[^\p{L}\p{N}])(${VINTAGE})`, 'giu'))) {
    const token = m[2]!.toUpperCase()
    let value = token
    if (/^[NM]/.test(token)) value = 'NV'
    else if (token.startsWith('’')) {
      const short = Number(token.slice(1))
      value = String(short <= (thisYear + 1) % 100 ? 2000 + short : 1900 + short)
    } else if (Number(token) > thisYear + 1) continue
    found.push({ value, index: m.index + m[1]!.length, length: token.length })
  }
  return found
}

const LAST_PRICE_RE = new RegExp(String.raw`(?:^|[\s/,–—-])(${PRICE})$`, 'i')
const NUMBERED_NAME_RE = /\b(?:bin|no|n[°º]?|block|lot|vat|batch|clone|cuv[ée]e|cru)\.?$/i
const MAX_PRICES = 3

interface PricedText {
  name: string
  prices: string[]
}

/**
 * The prices a line ends with, up to three ("£14.00 £23.00 £125.00"), and the
 * text before them. Null when it doesn't end in a price.
 * No lookbehind here or in `splitColumns`: iOS 15's WebKit has none.
 */
function takePrices(text: string): PricedText | null {
  let rest = text
    // "35/52 glass", "18.-"
    .replace(/([\d$£€])\s*(?:glass|bottle|gls?|btl|bt|each)\.?$/i, '$1')
    .replace(/(\d)[.,][-–—]$/, '$1')
    .replace(/[\s.,]+$/, '')
  // OCR of a smudge or a brace after the price: "65)".
  if (!rest.includes('(')) rest = rest.replace(/(\d)\s?\)+$/, '$1')
  const prices: string[] = []
  let next = Infinity
  /** What stands between this price and the one after it. */
  let gap = ''

  for (;;) {
    const m = rest.match(LAST_PRICE_RE)
    if (!m) break
    const price = m[1]!
    const value = priceValue(price)
    const before = rest.slice(0, rest.length - price.length)
    const bare = /^\d+$/.test(price)
    // "Château Margaux 1 200": 1200, or a name that ends in 1? Unclear, so not read.
    if (bare && value < 5 && gap === '' && next >= 100 && next < 1000 && prices.length === 1 && !/\d\s$/.test(before) && !NUMBERED_NAME_RE.test(before.trimEnd())) {
      return null
    }
    if (value > 9999 || value < 3 || looksLikeYear(price)) break
    if (bare && NUMBERED_NAME_RE.test(before.trimEnd())) break
    if (prices.length > 0 && bare && gap === '') {
      // Two bare numbers side by side. Rising, they are a glass and a bottle ("14 52"),
      // unless the second is a bin number from the next column ("72 4139").
      if (value < 5) break
      if (next > value * MAX_PAIR_RATIO) return null
      if (value > next) {
        // Falling, a large first number is part of the name ("Cuvée 738 45"); a small one is unclear.
        if (value > next * 6) break
        return null
      }
    }
    prices.unshift(price)
    next = value
    // "glass 16 bottle 62": the label goes with the price, but "Half Bottle" stays in the name.
    rest = before.replace(/[\s/,–—-]+$/, '')
    if (!/\bhalf\s+(?:glass|bottle|btl)$/i.test(rest)) rest = rest.replace(/\s(?:glass|gls?|bottle|btl)$/i, '').trimEnd()
    // "18gl 70btl", "6oz 16 9oz 23"
    rest = rest.replace(/\s\d{1,2}(?:[.,]\d)?\s?oz$/i, '').replace(/(\d)\s?(?:glass|gls?|bottle|btl|bt)$/i, '$1')
    gap = before.slice(rest.length).trim()
  }

  if (prices.length === 0 || prices.length > MAX_PRICES) return null
  // A lone small number is a page or a quantity, unless it's marked as money.
  const marked = prices.some((price) => /[$£€]|EUR|[.,]\d{1,2}(?!\d)/i.test(price))
  if (!marked && Math.max(...prices.map(priceValue)) < 8) return null
  return {
    name: rest.replace(/[\s,–—-]+N\/A$/i, '').trim(),
    prices: prices.map((price) => price.replace(THOUSANDS, ' ')),
  }
}

/**
 * When OCR reads across two menu columns, one physical line holds several
 * priced wines. Split after each price that another wine clearly follows.
 */
function splitColumns(line: string): string[] {
  // The next wine starts with a letter, its year, or a bin number: four digits,
  // or three when this list prints them.
  const nextWine = /^\d{3}\s/.test(line) ? /^(?:[\p{L}‘’'(]|\d{3,4}[.)]?\s+\p{L})/u : /^(?:[\p{L}‘’'(]|\d{4}[.)]?\s+\p{L})/u
  const segments: string[] = []
  let start = 0

  for (const m of line.matchAll(/[\d$£€]\s+(?=[\p{L}\d‘’'(])/gu)) {
    const left = line.slice(start, m.index + 1)
    const right = line.slice(m.index + m[0].length)
    if (!nextWine.test(right)) continue
    // "20 Year Old Tawny"
    if (/^(?:years?|yrs?|ans|a[nñ]os|points?|pts|glass|bottle|gls?|btl|bt|each|eur)\b/i.test(right)) continue
    const priced = takePrices(left)
    if (!priced || !/\p{L}{3}/u.test(priced.name) || !takePrices(right)) continue

    const vintages = findVintages(priced.name)
    const last = vintages[vintages.length - 1]
    const yearThenPrice = last != null && last.index + last.length >= priced.name.length - 1
    const nextHasYear = findVintages(right)[0]?.index === 0
    const marked = priced.prices.length > 1 || /[$£€.,]/.test(priced.prices[0]!)
    const twoWines =
      Number(priced.prices[0]) <= 99 && [priced.name, right].every((side) => saysWine(side) && /\p{L}\s+\p{L}/u.test(side))
    if (!yearThenPrice && !nextHasYear && !marked && !twoWines) continue

    segments.push(left)
    start = m.index + m[0].length
  }
  segments.push(line.slice(start))
  return segments
}

/** Bin numbers before the name: "3272 SANCERRE", "ROSÉ 5820 SAINT-ESTEPHE", "12. Merlot". */
function dropBinNumber(name: string, numberedList: boolean): string {
  const text = name.trim()
  if (NUMBER_NAMED_WINERY_RE.test(text)) return text
  const bin = text.match(numberedList ? /^(\D*?)\b\d{1,4}[.)]?\s+(?=\p{L})/u : /^(\D*?)\b(?:\d{3,4}|\d{1,4}[.)])\s+(?=\p{L})/u)
  // Letters before the number are kept, unless they are another column's heading.
  return bin && isFormatOnly(bin[1]!) ? text.slice(bin[0].length) : text
}

interface MenuContext {
  /** The kind of heading above: a wine one lets a name with no grape or place through. */
  heading: 'wine' | 'other' | null
  /** An unknown heading ("Wings", "Staff Picks") came after the wine one, so a name alone isn't enough. */
  interrupted: boolean
  /** The next line prints a year and no price, so it finishes the wine on this one. */
  continues: boolean
  /** Most of this list's wines have a year, so a bare name and price is only part of one. */
  printsYears: boolean
  numberedList: boolean
  /** A line that is only a grape and a price is a wine here, not a line of a contents page. */
  bareGrapes: boolean
}

/** One wine from one priced stretch of text, or null when it isn't clearly a wine. */
function readWine(segment: string, context: MenuContext): ParsedWine | null {
  const priced = takePrices(segment)
  if (!priced) return null

  // "2021 / 2022": the list says either may come. The first is kept.
  let text = priced.name.replace(/\b((?:19|20)\d{2})\s?\/\s?(?:19|20)\d{2}\b/, '$1')
  let vintages = findVintages(text)
  // A bin code or number before the year: "M12 NV Casa de Piedra".
  if (vintages.length > 0 && /^(?:[A-Z]{1,2}-?)?\d{1,4}\s*$/.test(text.slice(0, vintages[0]!.index)) && vintages[0]!.index > 0) {
    text = text.slice(vintages[0]!.index)
    vintages = findVintages(text)
  }
  if (vintages.length > 1) {
    const last = vintages[vintages.length - 1]!
    if (vintages[0]!.index > 0) return null
    if (!/\p{L}{3}/u.test(text.slice(last.index + last.length))) {
      // A four-digit bin number that looks like a year, then the year itself.
      text = text.slice(vintages[0]!.length).trim()
    } else {
      // The first wine's price was lost between two columns.
      text = text.slice(last.index)
    }
    vintages = findVintages(text)
  }

  const vintage = vintages[0]
  const yearFirst = vintage?.index === 0
  const before = vintage ? text.slice(0, vintage.index) : text
  const after = vintage ? text.slice(vintage.index + vintage.length) : ''
  const name = [dropBinNumber(before, context.numberedList), after]
    .join(' ')
    .replace(/\s+/g, ' ')
    // What is left of "(2021/22)".
    .replace(/\(\s*(?:\/\s*\d{2})?\s*\)/g, '')
    .replace(/([-–—])(?:\s+[-–—])+/g, '$1')
    .replace(/\s+,/g, ',')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/^[\s,.&/)–—-]+|[\s,.&/(–—-]+$/g, '')

  const bareGrape = context.heading === 'wine' && context.bareGrapes && (isKindOfWine(name) || isHouseWine(name))
  if ((name.match(/\p{L}/gu) ?? []).length < 3 || (isFormatOnly(name) && !bareGrape)) return null
  const said = withoutProducerWords(name)
  if (saysNotice(said) || saysOtherDrink(name)) return null

  const wine: ParsedWine = { vintage: vintage?.value ?? '', name, price: priced.prices.join(' / '), description: [] }
  const evidence = saysWine(name)
  if (context.heading === 'other' && !(vintage && evidence)) return null
  if (yearFirst) return wine

  // From here on the year doesn't lead, so something else has to say it's a wine.
  if (/^\s*[-–—]/.test(segment) || runsIntoNextColumn(name)) return null
  // A sentence: a tasting note that ends in a price.
  if (/\p{Ll}{3}\.\s+[\p{Lu}\d]/u.test(name) || name.split(' ').length > 18) return null
  if (vintage) {
    return evidence || saysCountry(name) || context.heading === 'wine' || priced.prices.length > 1 ? wine : null
  }

  if (saysFoodOrFlight(said) || context.continues) return null
  const wholeLine = !context.printsYears || priced.prices.length > 1
  if (isHeadingOnly(name)) return bareGrape && wholeLine ? wine : null
  // The end of a tasting note, wrapped onto a line of its own.
  if (/^(?:and|with|of|or|in|hints?|notes?)\b/i.test(name)) return null
  if (evidence) return wine
  return context.heading === 'wine' && !context.interrupted && wholeLine && /^[^\p{Ll}]/u.test(name) && name.split(' ').length <= 6 ? wine : null
}

/** Grape / region detail lines (line 2–3 under a wine on the reference menu). */
function isDetailLine(line: string): boolean {
  if (/\b(NV|19[5-9]\d|20\d{2})\s+\p{L}/iu.test(line)) return false
  if (/\betc\.?\b/i.test(line)) return true
  if (line.trim().endsWith('.') && (line.match(/,/g)?.length ?? 0) >= 1) return true

  const words = line.split(/\s+/).filter((w) => /\p{L}/u.test(w))
  if (words.length >= 2) {
    const caps = words.filter((w) => w.length > 2 && w === w.toUpperCase()).length
    if (caps / words.length > 0.6) return true
  }
  return false
}

/** "WAGNER FAMILY", "Garden Party": a short heading of its own, with nothing in it that says wine. */
function isUnknownHeading(line: string): boolean {
  if (/[,\d]/.test(line) || !/\p{L}{3}/u.test(line) || line.split(' ').length > 5 || saysWine(line)) return false
  if (line === line.toUpperCase()) return true
  // In title case it can also be the place printed under a wine.
  const capitalised = line.split(' ').every((word) => /^(?:\P{Ll}|(?:of|the|and|to|from|for|by|in|on|our|de|la|le|du|di)$)/u.test(word))
  return capitalised && !/\.$/.test(line) && !isHeadingOnly(line) && !saysCountry(line)
}

/** "White Wines 8", "Sparkling 3": a heading with a page number. */
function isNumberedHeading(line: string): boolean {
  const m = line.match(/^(\P{N}+?)\s\d{1,3}$/u)
  return m != null && isFormatOnly(m[1]!) && !isKindOfWine(m[1]!) && !isHouseWine(m[1]!)
}

/**
 * Which lines may be a wine with only a grape for a name ("Merlot 11"). A
 * contents page prints the same thing with page numbers, so it takes a wine
 * heading of its own (not the list's title), and nothing that looks like pages:
 * leader dots, numbered headings, page ranges ("20/21"), or numbers that only ever go up.
 */
function bareGrapeLines(
  lines: string[],
  leaders: boolean[],
  priced: (PricedText | null)[],
  headings: (MenuHeading | null)[],
): boolean[] {
  const allowed = lines.map(() => false)
  const unsure: { line: number; value: number }[] = []
  const isRange = (prices: string[]) => prices.length > 1 && priceValue(prices[prices.length - 1]!) < priceValue(prices[0]!) * 1.2
  const pages =
    lines.some(isNumberedHeading) || priced.some((price) => price != null && isHeadingOnly(price.name) && isRange(price.prices))
  let section = false
  let byTheGlass = false
  lines.forEach((line, i) => {
    if (headings[i] === 'wine') {
      section = !isListTitle(line)
      byTheGlass ||= /\bby the (?:glass|bottle)\b/i.test(line)
    } else if (headings[i] === 'other') {
      section = byTheGlass = false
    } else if (!priced[i] && isUnknownHeading(line)) {
      section = false
    }
    const price = priced[i]
    if (!section || !price || !(isKindOfWine(price.name) || isHouseWine(price.name))) return
    if (!price.prices.every((text) => /^\d+$/.test(text))) {
      allowed[i] = true
    } else if (pages) {
      return
    } else if (price.prices.length > 1) {
      allowed[i] = true
    } else if (!leaders[i]) {
      allowed[i] = true
      if (!byTheGlass) unsure.push({ line: i, value: Number(price.prices[0]) })
    }
  })
  if (unsure.length >= 3 && unsure.every(({ value }, i) => i === 0 || value >= unsure[i - 1]!.value)) {
    for (const { line } of unsure) allowed[line] = false
  }
  return allowed
}

/**
 * The wine type each line's heading gives it (#537). A grape or place heading
 * counts inside a colour one: "Whites", then "Chardonnay". A heading's reach ends
 * at the next one that could be a section of its own. Only White and Red carry on
 * past a region ("White Wines", "Burgundy", "California"): lists split those two
 * by region, but after "Champagne" a region is as likely the start of the still wines.
 */
function sectionTypes(lines: string[], priced: (PricedText | null)[], headings: (MenuHeading | null)[]): (WineType | null)[] {
  let colour: WineType | null = null
  let kind: WineType | null = null
  let place = false
  /** Nothing but column labels since the last heading, so one more belongs to it. */
  let underHeading = false
  const endSmallSection = () => {
    if (colour !== 'White' && colour !== 'Red') colour = null
  }
  return lines.map((line, i) => {
    if (priced[i]) {
      underHeading = false
      return kind ?? colour
    }
    if (headings[i] === 'other') {
      colour = kind = null
      return null
    }
    if (isColumnLabel(line, underHeading)) return kind ?? colour
    const isHeading = headings[i] != null || COLOUR_SECTION.test(foldText(line))
    // With a comma it is the place or grape printed under a wine: "Chablis, France".
    if (line.includes(',') || findVintages(line).length > 0) return kind ?? colour
    if (!isHeading) {
      // A place this reader doesn't know ("Graves") ends the one above ("Margaux").
      if (place && /^\p{Lu}[^\d.]*$/u.test(line) && line.split(' ').length <= 4) kind = null
      if (isUnknownHeading(line)) endSmallSection()
      return kind ?? colour
    }
    const found: HeadingType = headingType(line)
    underHeading = found.from !== 'none'
    if (found.from === 'colour') {
      colour = found.type
      kind = null
    } else if (found.from !== 'none') {
      endSmallSection()
      // "Pinot Noir" after "Whites": the reds' own heading was missed.
      if (found.type && colour && found.type !== colour) colour = null
      // One wine and then the next such line can be the grape printed under a wine, not a
      // heading. So it gives the next wine no type, but the heading before it is over too.
      const nextHeading = headings.findIndex((heading, j) => j > i && heading != null && !isColumnLabel(lines[j]!, j === i + 1))
      const wines = priced.slice(i + 1, nextHeading < 0 ? undefined : nextHeading).filter(Boolean).length
      if (wines >= 2) {
        kind = found.type
        place = found.from === 'place'
      } else if (found.type !== kind) {
        kind = null
      }
    } else {
      kind = null
      endSmallSection()
      // "Half Bottles", "Wines by the Glass": every colour together.
      if (isFormatOnly(line)) colour = null
    }
    return kind ?? colour
  })
}

/**
 * "GLASS BOTTLE", "5oz 8oz btl": what the prices below are for, not a section. One
 * word alone ("Bottles") can head a section, unless it is right under a heading.
 */
function isColumnLabel(line: string, underHeading: boolean): boolean {
  const found = foldText(line).match(/\p{L}+/gu) ?? []
  return found.length >= (underHeading ? 1 : 2) && found.every((word) => COLUMN_WORDS.test(word))
}

const COLUMN_WORDS = /^(?:glass|gls?|bottles?|btls?|bt|carafe|quartino|oz|ounces?|ml|cl|price|verre|bouteille|copa|botella|calice|bottiglia)$/

/** "Crisp Whites", "Full-Bodied Reds": a colour section with words of the restaurant's own. */
const COLOUR_SECTION = /^[^\d,]{0,40}\b(?:whites|reds|(?:white|red) wines?|vins? (?:blancs?|rouges?))$/

/**
 * Turn raw OCR text into discrete wine entries before scoring.
 * A wine is a line that ends in a price and has a year, a grape, a region or
 * another wine word, or a wine heading above it. Everything else is skipped
 * (headings, dishes, cocktails, notices) or attached as description.
 */
export function parseMenuWines(menuText: string): ParsedWine[] {
  const marked = menuText.split('\n').map(markLine)
  const shortYears = marked.filter((line) => /’\d{2}(?![\p{L}\p{N}])/u.test(line)).length >= 2
  const kept = marked
    .map((line) => ({ text: cleanLine(shortYears ? restoreShortYears(line) : line), leaders: line.includes(LEADER) }))
    .filter(({ text }) => text.length >= 3 && !isMostlyGarbage(text))
  const lines = kept.map(({ text }) => text)
  const priced = lines.map((line) => takePrices(line))
  const numbered = lines.filter((line, i) => priced[i] && /^\d{1,2}[.)]?\s+\p{L}/u.test(line)).length
  const numberedList = numbered >= 3 && numbered >= priced.filter(Boolean).length / 2
  const withYear = lines.filter((line) => findVintages(line).length > 0).length
  const printsYears = withYear > priced.filter(Boolean).length / 4

  const wines: ParsedWine[] = []
  let recentBatch: ParsedWine[] = []
  let heading: MenuContext['heading'] = null
  let interrupted = false

  const headings = lines.map((line, i) => (priced[i] || findVintages(line).length > 0 ? null : menuHeading(line)))
  const sections = sectionTypes(lines, priced, headings)
  const bareGrapes = bareGrapeLines(lines, kept.map(({ leaders }) => leaders), priced, headings)

  lines.forEach((line, i) => {
    const found = headings[i]
    if (found) {
      if (found !== 'label' && !(found === 'wine' && heading === 'other' && /^by the (?:glass|bottle)$/i.test(line))) {
        heading = found
        interrupted = false
      }
      recentBatch = []
      return
    }
    // "COCKTAILS 14"
    if (priced[i] && /^(?:\p{L}+\s)?(?:cocktails|mocktails|beers|spirits)$/iu.test(priced[i]!.name)) {
      heading = 'other'
      recentBatch = []
      return
    }
    if (isFoodLine(line) || /\bcorkage\b/i.test(line)) return

    // Past a heading: two columns can put one in the middle of a wine.
    const nextIndex = lines.findIndex((_, j) => j > i && !headings[j])
    const next = lines[nextIndex] ?? ''
    const context: MenuContext = {
      heading,
      interrupted,
      continues: !priced[nextIndex] && findVintages(next).length > 0 && !saysNotice(next),
      printsYears,
      numberedList,
      bareGrapes: bareGrapes[i]!,
    }
    const segments = priced[i]
      ? splitColumns(line)
          .map((segment) => readWine(segment, context))
          .filter((wine) => wine != null)
      : []
    if (segments.length > 0) {
      // Two columns on one line: the heading above may belong to only one of them.
      const section = segments.length === 1 ? sections[i] : null
      if (section && lineDisputes(section, segments[0]!.name)) segments[0]!.unsure = true
      else if (section) segments[0]!.type = section
      recentBatch = segments
      wines.push(...segments)
      return
    }

    if (priced[i] && isHeadingOnly(priced[i]!.name)) return
    // It may start a food or drink section we don't know, so the wine one ends here.
    if (!priced[i] && isUnknownHeading(line)) {
      // In title case it may only be a village or a producer, so a line with a year still counts.
      if (heading === 'wine' && line === line.toUpperCase()) heading = null
      interrupted = true
      recentBatch = []
      return
    }

    if (recentBatch.length > 0 && isDetailLine(line)) {
      const parts = splitDetailLine(line)
      const assigned =
        parts.length === recentBatch.length
          ? parts
          : parts.length > recentBatch.length
            ? mergeParts(parts, recentBatch.length)
            : [line]
      assigned.forEach((p, j) => recentBatch[j]!.description.push(p))
      recentBatch = []
    }
  })

  return wines
}

/** When OCR merges grape/region lines from two columns, split on sentence boundaries. */
export function splitDetailLine(line: string): string[] {
  const parts = line
    .split(/\.\s+(?=[A-Z])/)
    // The split takes the period, so put it back. iOS 15.0 can't parse a lookbehind (#519).
    .map((p, i, all) => (i < all.length - 1 ? `${p}.` : p).trim())
    .filter((p) => p.length >= 6)
  return parts.length > 0 ? parts : [line]
}

/** Merge over-split OCR fragments back into one description per wine. */
function mergeParts(parts: string[], count: number): string[] {
  if (count <= 0) return []
  if (count === 1) return [parts.join(' ')]
  const per = Math.ceil(parts.length / count)
  return Array.from({ length: count }, (_, i) =>
    parts.slice(i * per, (i + 1) * per).join(' '),
  )
}

interface Preference {
  avg: number
  count: number
}

function preferencesBy(
  wines: Wine[],
  key: (w: Wine) => string,
  rankingPreference: RankingPreference,
): Map<string, Preference> {
  const groups = new Map<string, number[]>()
  for (const w of wines) {
    const k = key(w).toLowerCase().trim()
    if (!k) continue
    groups.set(k, [...(groups.get(k) ?? []), compositeScore(w, rankingPreference)])
  }
  return new Map(
    [...groups.entries()].map(([k, ratings]) => [
      k,
      { avg: ratings.reduce((s, r) => s + r, 0) / ratings.length, count: ratings.length },
    ]),
  )
}

/** A grape, not a style or a place ("Champagne", "Red Blend"), so it can be said of any type. */
function isPlainGrape([phrase, type]: readonly [string, WineType]): boolean {
  return (type === 'Red' || type === 'White') && !/\b(?:red|white|blend)\b/.test(phrase)
}

function triedAsOtherType(tried: Wine[], grape: string, type: WineType): boolean {
  return tried.some((w) => w.status !== 'wishlist' && w.type !== type && containsPhrase(w.varietal, grape))
}

/** "a red Pinot Noir", "an orange Pinot Gris", but a style already says its own: "a Champagne", "a Red Blend". */
function withType(hit: readonly [string, WineType], grape: string, type: WineType): string {
  if (!isPlainGrape(hit)) return `a ${grape}`
  return `${type === 'Orange' ? 'an' : 'a'} ${type.toLowerCase()} ${grape}`
}

/** Wines whose failure has been reported: the same list is scored again as the page changes. */
const reportedWines = new WeakSet<ParsedMenuWine>()

/** Every wine read, best first. One that can't be ranked is still there, last and without a score (#936). */
export function matchParsedMenuWines(
  parsed: ParsedMenuWine[],
  tried: Wine[],
  rankingPreference: RankingPreference = 'balanced',
  tastePrior: TastePrior | null = null,
): MenuMatch[] {
  const failed: ParsedMenuWine[] = []
  let firstError: unknown
  let rank: ReturnType<typeof wineRanker> | undefined
  const matches = parsed.map((wine) => {
    try {
      // Made in here, so a cellar that can't be read costs the scores, not the list.
      rank ??= wineRanker(tried, rankingPreference, tastePrior)
      return rank(wine)
    } catch (error) {
      if (failed.length === 0) firstError = error
      failed.push(wine)
      return unscoredMatch(wine)
    }
  })

  if (failed.some((wine) => !reportedWines.has(wine))) {
    for (const wine of failed) if (wine) reportedWines.add(wine)
    console.warn('Could not rank every wine', firstError)
    reportScanError(firstError, 'A scanned wine could not be ranked', { wines: parsed.length, wines_failed: failed.length })
  }
  return matches.sort(bestFirst)
}

/** A wine that couldn't be ranked, from the words that can be read. It must not fail, whatever the scan sent. */
function unscoredMatch(wine: ParsedMenuWine): MenuMatch {
  const words = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')
  const [vintage, winery, name] = [words(wine?.vintage), words(wine?.winery), words(wine?.name)]
  const wineName = name || winery || 'Unnamed wine'
  return {
    line: [/^nv$/i.test(vintage) ? '' : vintage, name && winery, wineName].filter(Boolean).join(' '),
    winery: (name && winery) || undefined,
    wineName,
    vintage,
    description: words(wine?.description) || undefined,
    price: words(wine?.price) || null,
    score: 50,
    reasons: [],
    scanned: wine,
    fallback: true,
    unscored: true,
  }
}

/** Reads the cellar once, and gives what scores one menu wine by it. */
function wineRanker(
  tried: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): (wine: ParsedMenuWine) => MenuMatch {
  // A bottle still waiting for its score says nothing about what they like.
  const cellar = tried.filter((w) => compositeScore(w, rankingPreference) > 0)
  // Keyed by the grape, and by the grape and the rated wine's type.
  const varietalPrefs = new Map<string, Preference>()
  for (const w of cellar) {
    const v = w.varietal.toLowerCase().trim()
    if (!v) continue
    const score = compositeScore(w, rankingPreference)
    for (const [keyword] of VARIETALS) {
      if (containsPhrase(v, keyword) || containsPhrase(keyword, v)) {
        for (const key of [keyword, `${keyword}|${w.type}`]) {
          const cur = varietalPrefs.get(key)
          varietalPrefs.set(key, {
            avg: cur ? (cur.avg * cur.count + score) / (cur.count + 1) : score,
            count: (cur?.count ?? 0) + 1,
          })
        }
      }
    }
  }
  const typePrefs = preferencesBy(cellar, (w) => w.type, rankingPreference)
  const lovedRegions = new Map<string, Wine[]>()
  for (const w of cellar) {
    if (wineEnjoyment(w) >= 8 && w.region.trim()) {
      for (const region of REGIONS) {
        if (containsPhrase(w.region, region)) lovedRegions.set(region, [...(lovedRegions.get(region) ?? []), w])
      }
    }
  }

  const findSameBottle = sameBottleFinder(tried)

  return (wine) => {
    const { winery, name: wineName } = normalizeMenuWineFields(wine.winery, wine.name)
    const displayLine = formatMenuWineLine(wine.vintage, winery, wineName)
    const description = wine.description || undefined
    const searchText = `${winery} ${wineName} ${displayLine} ${description ?? ''}`.toLowerCase()

    // The fields as they were read: the split above can guess the producer wrong.
    const menuVintage = /^\d{4}$/.test(wine.vintage.trim()) ? Number(wine.vintage) : null
    const found = findSameBottle({ winery: wine.winery, name: wine.name, vintage: menuVintage })
    const cellarWine = found?.wine
    const cellarScore = cellarWine ? compositeScore(cellarWine, rankingPreference) : 0
    const cellarVintage =
      menuVintage != null && cellarWine?.vintage != null && cellarWine.vintage !== menuVintage
        ? cellarWine.vintage
        : undefined

    // The grape and region can come from the scan's own fields too, not only the printed line.
    const words = menuScoreWords({ scanned: wine, line: displayLine, wineName, description })
    const grapeText = `${words.varietal} ${searchText}`
    const varietalHit = words.grapeType === null ? undefined : findPhrase(grapeText, VARIETALS)
    const regionHit = findRegion(`${words.region} ${searchText}`, REGIONS)
    const type = words.type ?? varietalHit?.[1]

    let score: number
    let fallback = false
    let standInReason: string | undefined
    const reasons: string[] = []

    if (cellarScore > 0) {
      score = cellarScore * 10
      reasons.push(`In your cellar — you rated ${cellarVintage ? `the ${cellarVintage}` : 'it'} ${formatScoreOutOf(cellarScore)}`)
    } else {
      // An unrated bottle is scored like a new wine.
      if (cellarWine) reasons.push(`In your cellar — ${cellarVintage ? `the ${cellarVintage}, ` : ''}not rated yet`)
      // Only wines of this one's type speak for its grape, when its type is known.
      const pref = varietalHit
        ? varietalPrefs.get(words.grapeType ? `${varietalHit[0]}|${words.grapeType}` : varietalHit[0])
        : undefined
      const typePref = type ? typePrefs.get(type.toLowerCase()) : undefined
      // The taste quiz fills in where the cellar has nothing on this grape.
      // A grape they named in the quiz beats their average for the type.
      const fit =
        !pref && tastePrior
          ? quizFit(tastePrior, { name: `${winery} ${wineName}`, ...words })
          : null
      if (pref) {
        score = pref.avg * 9 + 5
        const label = varietalHit![0].replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        reasons.push(
          pref.count === 1
            ? `You rated a ${label} ${formatScoreOutOf(pref.avg)}`
            : `You average ${formatScoreAverage(pref.avg)} across ${pref.count} ${label} wines`,
        )
      } else if (fit?.fromGrape) {
        score = fit.score * 9 + 5
        reasons.push(fit.reason)
      } else if (typePref) {
        score = typePref.avg * 7.5 + 5
        reasons.push(`You average ${formatScoreAverage(typePref.avg)} on ${type} wines`)
      } else if (fit) {
        score = fit.score * 9 + 5
        reasons.push(fit.reason)
        // Something they haven't tried: explorers get a nudge toward it,
        // people who stick to favourites a nudge away.
        const nudge = Math.round((tastePrior!.adventure - 0.5) * 8)
        score += nudge
        if (nudge >= 2) reasons.push('Something new to explore')
      } else {
        score = 50
        fallback = true
        // Never "No Pinot Noir yet" on a Champagne: only a grape of the wine's own type is named,
        // or one they have tried as another type, which the sentence then says (#557).
        const named = words.grapeType
          ? (findPhrase(grapeText, VARIETALS.filter(([, of]) => of === words.grapeType)) ??
            (varietalHit && isPlainGrape(varietalHit) && triedAsOtherType(tried, varietalHit[0], words.grapeType) ? varietalHit : undefined))
          : varietalHit
        const grape = named?.[0].replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        if (grape && tried.some((w) => containsPhrase(w.varietal, named![0]))) {
          const other = words.grapeType && triedAsOtherType(tried, named![0], words.grapeType)
          standInReason = `You haven't rated ${other ? withType(named!, grape, words.grapeType!) : `a ${grape}`} yet`
        } else if (!cellarWine) {
          standInReason = grape ? `No ${grape} in your cellar yet — an adventure` : 'New territory for your cellar'
        }
        if (standInReason) reasons.push(standInReason)
      }
      // A red they loved from Napa is no reason to pick a Chardonnay.
      const fav = regionHit ? lovedRegions.get(regionHit)?.filter((w) => !type || w.type === type).pop() : undefined
      if (regionHit && fav) {
        score += 5
        fallback = false
        reasons.push(
          `You loved ${fav.name} from ${regionHit.replace(/(^|\s)\S/g, (c) => c.toUpperCase())}`,
        )
      }
    }

    return {
      line: displayLine,
      winery: winery || undefined,
      wineName,
      vintage: wine.vintage,
      description,
      price: wine.price,
      score: Math.round(Math.min(score, 100)),
      reasons,
      cellarWine,
      cellarVintage,
      newVintage: found && !found.hasVintage ? (menuVintage ?? undefined) : undefined,
      scanned: wine,
      fallback: fallback || undefined,
      standInReason,
    }
  }
}

/** Best first. A stand-in 50 says nothing about the wine, so it comes after every real score, low ones too (#510). */
function bestFirst(a: MenuMatch, b: MenuMatch): number {
  return Number(a.fallback ?? false) - Number(b.fallback ?? false) || b.score - a.score
}

/**
 * No wine on the list got a real score from the cellar or the quiz, so the order
 * means nothing: no percentages, no top pick (#493).
 */
export function isUnranked(matches: readonly MenuMatch[]): boolean {
  return matches.length > 0 && matches.every((m) => m.fallback)
}

/** What one card of the results shows, which depends on the rest of the list (#565). */
export interface MenuCard {
  /** A wine nothing is known about on a ranked list: no percentage, and a line saying so. Opened, it shows the guess the form would (#960). */
  unknown: boolean
  /** The first card, when its percentage is higher than every other scored card's. A tie has no top pick. */
  topPick: boolean
  /** The first card of any ranked list can be shared, top pick or not. */
  canShare: boolean
  reasons: string[]
}

export function menuCard(matches: readonly MenuMatch[], index: number): MenuCard {
  const match = matches[index]
  const ranked = !isUnranked(matches)
  const unknown = ranked && match.fallback === true
  const first = ranked && index === 0 && !unknown
  return {
    unknown,
    topPick: first && matches.every((m, i) => i === 0 || m.fallback || m.score < match.score),
    canShare: first,
    reasons: unknown ? match.reasons.filter((r) => r !== match.standInReason) : match.reasons,
  }
}

/**
 * What unranked results say above the list. The quiz is offered only to someone
 * with no quiz and no rated wine; anyone else is told the list couldn't be matched.
 */
export function unrankedNotice(
  matches: readonly MenuMatch[],
  tried: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): 'quiz' | 'no-match' | null {
  if (!isUnranked(matches)) return null
  const rated = tried.some((w) => compositeScore(w, rankingPreference) > 0)
  return tastePrior || rated ? 'no-match' : 'quiz'
}

/** The same wines scored and sorted again, without a new scan (#493). */
export function rescoreMenuMatches(
  matches: readonly MenuMatch[],
  tried: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): MenuMatch[] {
  return matchParsedMenuWines(matches.map((m) => m.scanned), tried, rankingPreference, tastePrior)
}

/**
 * Unranked results, ranked now that the quiz was taken or a first wine was rated.
 * A cellar that loads late never moves a list by itself (`lib/menuResults.ts`).
 * Null when there is nothing to change, including when the list still can't be
 * ranked, so asking again and again never loops.
 */
export function rankedSince(
  matches: readonly MenuMatch[],
  tried: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): MenuMatch[] | null {
  if (!isUnranked(matches)) return null
  const next = rescoreMenuMatches(matches, tried, rankingPreference, tastePrior)
  return isUnranked(next) ? null : next
}

/** The card's cellar button. Another vintage of a wine they have can still be added. */
export function cellarButton(match: MenuMatch): { label: string; inCellar: boolean } {
  if (match.newVintage) return { label: `Add the ${match.newVintage}`, inCellar: false }
  return match.cellarWine ? { label: 'In your cellar', inCellar: true } : { label: 'Add to cellar', inCellar: false }
}

/** The wines in the basic scan's text, in the shape the AI scan gives. */
export function readMenuText(menuText: string): ParsedMenuWine[] {
  return parseMenuWines(menuText).map((w) => ({
    vintage: w.vintage,
    name: w.name,
    price: w.price,
    description: w.description.join(' ') || undefined,
    type: w.type,
    unsure: w.unsure,
  }))
}

export function matchMenu(
  menuText: string,
  cellar: Wine[],
  rankingPreference: RankingPreference = 'balanced',
  tastePrior: TastePrior | null = null,
): MenuMatch[] {
  return matchParsedMenuWines(readMenuText(menuText), cellar, rankingPreference, tastePrior)
}

/** Results from another photo of the same shelf join the list once each, best first. */
export function mergeMenuMatches(previous: MenuMatch[], next: MenuMatch[]): MenuMatch[] {
  if (previous.length === 0) return next
  const key = (m: MenuMatch) => m.line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const seen = new Set(previous.map(key))
  const added = next.filter((m) => {
    const k = key(m)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return [...previous, ...added].sort(bestFirst)
}
