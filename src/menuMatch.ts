import type { RankingPreference, Wine } from './types'
import { REGIONS, VARIETALS } from './scanner'
import { containsPhrase, findPhrase, findRegion } from './textMatch'
import { compositeScore, wineEnjoyment } from './lib/ranking'
import { formatScoreAverage, formatScoreOutOf } from './lib/scoreScale'
import { formatMenuWineLine, normalizeMenuWineFields } from './lib/menuWineParse'
import { PRICE, looksLikeYear, priceValue } from './lib/menuPrice'
import {
  isFormatOnly,
  isHeadingOnly,
  menuHeading,
  runsIntoNextColumn,
  saysCountry,
  saysFoodOrFlight,
  saysNotice,
  saysOtherDrink,
  saysWine,
} from './lib/menuWords'
import { sameBottleFinder } from './lib/sameBottle'
import { quizFit, type TastePrior } from './lib/tasteQuiz'

export interface ParsedMenuWine {
  vintage: string
  name: string
  winery?: string
  price: string | null
  description?: string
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
}

interface ParsedWine {
  /** A year, "NV", or empty when the menu prints none. */
  vintage: string
  name: string
  /** As printed. A glass and a bottle price are joined: "14 / 52". */
  price: string
  description: string[]
}

const FOOD_RE =
  /\b(octopus|calamari|shrimp|prawn|scallop|lobster|crab|oyster|salmon|tuna|halibut|cod|snapper|branzino|chicken|beef|pork|lamb|duck|venison|steak|burger|meatball|pasta|risotto|pizza|salad|soup|appetizer|entree|bruschetta|charcuterie board)s?\b/i

/** Wineries named after something on the food list. */
const FOOD_NAMED_WINERY_RE = /\b(oyster bay|billecart[- ]salmon|duck pond|salmon (?:run|creek))\b/gi

/** Wineries whose name starts with a number that isn't a bin number. */
const NUMBER_NAMED_WINERY_RE = /^(1000 stories|1865|337|900 grapes)\b/i

const VINTAGE = String.raw`(?:N\.?V\b\.?|MV\b|(?:19[5-9]\d|20\d{2})\b|’\d{2}(?![\p{L}\p{N}]))`

function cleanLine(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // A short year ('22) keeps its apostrophe, however it was read. OCR can
    // join it to the name ("Duveau’20").
    .replace(/(^|\P{N})[‘’'´`](\d{2})(?![\p{L}\p{N}])/gu, '$1 ’$2')
    // "13 | 60" is two prices; any other bar is a column rule or a separator.
    .replace(/(\d)\s*[|¦‖]\s*(?=[$£€]?\s?\d)/g, '$1 / ')
    .replace(/[|¦‖\\`~^*#@+=<>[\]{}]/g, ' ')
    .replace(/[^\p{L}\p{N}\s,.'‘’\-–—&()/$£€%]/gu, ' ')
    // Leader dots, printed together or apart.
    .replace(/\.(?:\s*\.)+/g, ' ')
    .replace(/\s+/g, ' ')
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
const NUMBERED_NAME_RE = /\b(?:bin|no|block|lot|vat|batch|clone|cuv[ée]e|cru)\.?$/i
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
    // "1 200 €"
    .replace(/(^|[^\d/,.\s]\s)(\d) (\d{3}\s?€)$/, '$1$2,$3')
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
    if (value > 9999 || value < 3 || looksLikeYear(price)) break
    if (bare && NUMBERED_NAME_RE.test(before.trimEnd())) break
    if (prices.length > 0 && bare && gap === '') {
      // Two bare numbers side by side. Rising, they are a glass and a bottle ("14 52"),
      // unless the second is a bin number from the next column ("72 4139").
      if (value < 5) break
      if (next > value * 12) return null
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
    gap = before.slice(rest.length).trim()
  }

  if (prices.length === 0 || prices.length > MAX_PRICES) return null
  // A lone small number is a page or a quantity, unless it's marked as money.
  const marked = prices.some((price) => /[$£€]|EUR|[.,]\d{1,2}(?!\d)/i.test(price))
  if (!marked && Math.max(...prices.map(priceValue)) < 8) return null
  return { name: rest.replace(/[\s,–—-]+N\/A$/i, '').trim(), prices }
}

/**
 * When OCR reads across two menu columns, one physical line holds several
 * priced wines. Split after each price that another wine clearly follows.
 */
function splitColumns(line: string): string[] {
  // The next wine starts with a letter, its year, or a bin number: four digits,
  // or three when this list prints them.
  const nextWine = /^\d{3}\s/.test(line) ? /^(?:[\p{L}‘’'(]|\d{3,4}\s+\p{L})/u : /^(?:[\p{L}‘’'(]|\d{4}\s+\p{L})/u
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
  const bin = text.match(numberedList ? /^(\D*?)\b\d{1,4}[.)]?\s+(?=\p{L})/u : /^(\D*?)\b(?:\d{3,4}|\d{1,3}[.)])\s+(?=\p{L})/u)
  // Letters before the number are kept, unless they are another column's heading.
  return bin && isFormatOnly(bin[1]!) ? text.slice(bin[0].length) : text
}

interface MenuContext {
  /** The kind of heading above: a wine one lets a name with no grape or place through. */
  heading: 'wine' | 'other' | null
  /** The next line prints a year and no price, so it finishes the wine on this one. */
  continues: boolean
  /** Most of this list's wines have a year, so a bare name and price is only part of one. */
  printsYears: boolean
  numberedList: boolean
}

/** One wine from one priced stretch of text, or null when it isn't clearly a wine. */
function readWine(segment: string, context: MenuContext): ParsedWine | null {
  const priced = takePrices(segment)
  if (!priced) return null

  let text = priced.name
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

  if ((name.match(/\p{L}/gu) ?? []).length < 3 || isFormatOnly(name)) return null
  if (saysNotice(name) || saysOtherDrink(name)) return null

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

  if (isHeadingOnly(name) || saysFoodOrFlight(name)) return null
  if (context.continues) return null
  // The end of a tasting note, wrapped onto a line of its own.
  if (/^(?:and|with|of|or|in|hints?|notes?)\b/i.test(name)) return null
  if (evidence) return wine
  const wholeLine = !context.printsYears || priced.prices.length > 1
  return context.heading === 'wine' && wholeLine && /^[^\p{Ll}]/u.test(name) && name.split(' ').length <= 6 ? wine : null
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

/** "WAGNER FAMILY": a heading of its own, with nothing in it that says wine. */
function isUnknownHeading(line: string): boolean {
  return (
    line === line.toUpperCase() && !/[,\d]/.test(line) && /\p{L}{3}/u.test(line) && line.split(' ').length <= 5 && !saysWine(line)
  )
}

/**
 * Turn raw OCR text into discrete wine entries before scoring.
 * A wine is a line that ends in a price and has a year, a grape, a region or
 * another wine word, or a wine heading above it. Everything else is skipped
 * (headings, dishes, cocktails, notices) or attached as description.
 */
export function parseMenuWines(menuText: string): ParsedWine[] {
  const lines = menuText
    .split('\n')
    .map(cleanLine)
    .filter((line) => line.length >= 3 && !isMostlyGarbage(line))
  const priced = lines.map((line) => takePrices(line))
  const numbered = lines.filter((line, i) => priced[i] && /^\d{1,2}[.)]?\s+\p{L}/u.test(line)).length
  const numberedList = numbered >= 3 && numbered >= priced.filter(Boolean).length / 2
  const withYear = lines.filter((line) => findVintages(line).length > 0).length
  const printsYears = withYear > priced.filter(Boolean).length / 4

  const wines: ParsedWine[] = []
  let recentBatch: ParsedWine[] = []
  let heading: MenuContext['heading'] = null

  const headings = lines.map((line, i) => (priced[i] || findVintages(line).length > 0 ? null : menuHeading(line)))

  lines.forEach((line, i) => {
    const found = headings[i]
    if (found) {
      if (found !== 'label' && !(found === 'wine' && heading === 'other' && /^by the (?:glass|bottle)$/i.test(line))) heading = found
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
      continues: !priced[nextIndex] && findVintages(next).length > 0 && !saysNotice(next),
      printsYears,
      numberedList,
    }
    const segments = priced[i]
      ? splitColumns(line)
          .map((segment) => readWine(segment, context))
          .filter((wine) => wine != null)
      : []
    if (segments.length > 0) {
      recentBatch = segments
      wines.push(...segments)
      return
    }

    if (priced[i] && isHeadingOnly(priced[i]!.name)) return
    if (!priced[i] && isUnknownHeading(line)) {
      if (heading === 'wine') heading = null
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
function splitDetailLine(line: string): string[] {
  const parts = line
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .map((p) => p.trim())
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

export function matchParsedMenuWines(
  parsed: ParsedMenuWine[],
  tried: Wine[],
  rankingPreference: RankingPreference = 'balanced',
  tastePrior: TastePrior | null = null,
): MenuMatch[] {
  // A bottle still waiting for its score says nothing about what they like.
  const cellar = tried.filter((w) => compositeScore(w, rankingPreference) > 0)
  const varietalPrefs = new Map<string, Preference>()
  for (const w of cellar) {
    const v = w.varietal.toLowerCase().trim()
    if (!v) continue
    const score = compositeScore(w, rankingPreference)
    for (const [keyword] of VARIETALS) {
      if (containsPhrase(v, keyword) || containsPhrase(keyword, v)) {
        const cur = varietalPrefs.get(keyword)
        varietalPrefs.set(keyword, {
          avg: cur ? (cur.avg * cur.count + score) / (cur.count + 1) : score,
          count: (cur?.count ?? 0) + 1,
        })
      }
    }
  }
  const typePrefs = preferencesBy(cellar, (w) => w.type, rankingPreference)
  const lovedRegions = new Map<string, Wine>()
  for (const w of cellar) {
    if (wineEnjoyment(w) >= 8 && w.region.trim()) {
      for (const region of REGIONS) {
        if (containsPhrase(w.region, region)) lovedRegions.set(region, w)
      }
    }
  }

  const findSameBottle = sameBottleFinder(tried)
  const matches: MenuMatch[] = []

  for (const wine of parsed) {
    const { winery, name: wineName } = normalizeMenuWineFields(wine.winery, wine.name)
    const displayLine = formatMenuWineLine(wine.vintage, winery, wineName)
    const searchText = `${winery} ${wineName} ${displayLine} ${wine.description ?? ''}`.toLowerCase()

    // The fields as they were read: the split above can guess the producer wrong.
    const menuVintage = /^\d{4}$/.test(wine.vintage.trim()) ? Number(wine.vintage) : null
    const found = findSameBottle({ winery: wine.winery, name: wine.name, vintage: menuVintage })
    const cellarWine = found?.wine
    const cellarScore = cellarWine ? compositeScore(cellarWine, rankingPreference) : 0
    const cellarVintage =
      menuVintage != null && cellarWine?.vintage != null && cellarWine.vintage !== menuVintage
        ? cellarWine.vintage
        : undefined

    const varietalHit = findPhrase(searchText, VARIETALS)
    const regionHit = findRegion(searchText, REGIONS)

    let score: number
    const reasons: string[] = []

    if (cellarScore > 0) {
      score = cellarScore * 10
      reasons.push(`In your cellar — you rated ${cellarVintage ? `the ${cellarVintage}` : 'it'} ${formatScoreOutOf(cellarScore)}`)
    } else {
      // An unrated bottle is scored like a new wine.
      if (cellarWine) reasons.push(`In your cellar — ${cellarVintage ? `the ${cellarVintage}, ` : ''}not rated yet`)
      const pref = varietalHit ? varietalPrefs.get(varietalHit[0]) : undefined
      const typePref = varietalHit ? typePrefs.get(varietalHit[1].toLowerCase()) : undefined
      // The taste quiz fills in where the cellar has nothing on this grape.
      // A grape they named in the quiz beats their average for the type.
      const fit =
        !pref && tastePrior
          ? quizFit(tastePrior, { name: `${winery} ${wineName}`, extraText: searchText })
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
        reasons.push(`You average ${formatScoreAverage(typePref.avg)} on ${varietalHit![1]} wines`)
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
        const grape = varietalHit?.[0].replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        if (grape && tried.some((w) => containsPhrase(w.varietal, varietalHit![0]))) {
          reasons.push(`You haven't rated a ${grape} yet`)
        } else if (!cellarWine) {
          reasons.push(grape ? `No ${grape} in your cellar yet — an adventure` : 'New territory for your cellar')
        }
      }
      if (regionHit && lovedRegions.has(regionHit)) {
        score += 5
        const fav = lovedRegions.get(regionHit)!
        reasons.push(
          `You loved ${fav.name} from ${regionHit.replace(/(^|\s)\S/g, (c) => c.toUpperCase())}`,
        )
      }
    }

    matches.push({
      line: displayLine,
      winery: winery || undefined,
      wineName,
      vintage: wine.vintage,
      description: wine.description || undefined,
      price: wine.price,
      score: Math.round(Math.min(score, 100)),
      reasons,
      cellarWine,
      cellarVintage,
      newVintage: found && !found.hasVintage ? (menuVintage ?? undefined) : undefined,
    })
  }

  return matches.sort((a, b) => b.score - a.score)
}

/** The card's cellar button. Another vintage of a wine they have can still be added. */
export function cellarButton(match: MenuMatch): { label: string; inCellar: boolean } {
  if (match.newVintage) return { label: `Add the ${match.newVintage}`, inCellar: false }
  return match.cellarWine ? { label: 'In your cellar', inCellar: true } : { label: 'Add to cellar', inCellar: false }
}

export function matchMenu(
  menuText: string,
  cellar: Wine[],
  rankingPreference: RankingPreference = 'balanced',
  tastePrior: TastePrior | null = null,
): MenuMatch[] {
  const parsedRaw = parseMenuWines(menuText)
  const parsed: ParsedMenuWine[] = parsedRaw.map((w) => ({
    vintage: w.vintage,
    name: w.name,
    price: w.price,
    description: w.description.join(' ') || undefined,
  }))
  return matchParsedMenuWines(parsed, cellar, rankingPreference, tastePrior)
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
  return [...previous, ...added].sort((a, b) => b.score - a.score)
}
