import type { RankingPreference, Wine } from './types'
import { REGIONS, VARIETALS } from './scanner'
import { containsPhrase, findPhrase, findRegion } from './textMatch'
import { compositeScore, wineEnjoyment } from './lib/ranking'
import { formatScoreAverage, formatScoreOutOf } from './lib/scoreScale'
import { formatMenuWineLine, normalizeMenuWineFields } from './lib/menuWineParse'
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
  /** The wine as the scan read it, so the same results can be scored again. */
  scanned: ParsedMenuWine
  /** Neither the cellar nor the quiz says anything about this wine: `score` is a stand-in (#493). */
  fallback?: boolean
}

interface ParsedWine {
  vintage: string
  name: string
  price: string
  description: string[]
}

const FOOD_RE =
  /\b(octopus|calamari|shrimp|prawn|scallop|lobster|crab|oyster|salmon|tuna|halibut|cod|snapper|branzino|chicken|beef|pork|lamb|duck|venison|steak|burger|meatball|pasta|risotto|pizza|salad|soup|appetizer|entree|bruschetta|charcuterie board)\b/i

/** Category column headers — never wines, even when OCR merges columns ("Bubbles Rosé"). */
const SECTION_WORDS = new Set([
  'bubbles', 'bubble', 'white', 'whites', 'red', 'reds', 'rose', 'roses', 'rosé', 'rosés',
  'skin-contact', 'skin', 'contact', 'funky', 'stuff', 'sparkling', 'dessert', 'fortified',
  'all', 'bottles', 'corkage', 'wines', 'by', 'the', 'glass',
])

const VINTAGE_RE = /\b(NV|19[5-9]\d|20\d{2})\b/gi

function cleanLine(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[|¦‖\\`~^*#@+=<>[\]{}]/g, ' ')
    .replace(/[^\p{L}\p{N}\s,.'’\-–—&()/$%]/gu, ' ')
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isMostlyGarbage(line: string): boolean {
  if (!line) return true
  const clean = (line.match(/[\p{L}\p{N}\s,.'’\-–—&()/$%]/gu) ?? []).length
  return clean / line.length < 0.65
}

/**
 * Restaurant wine lines: vintage (NV or year) + producer/name + trailing price.
 * When OCR reads across two menu columns, one physical line may contain several
 * of these — split them before anything else.
 */
function extractWineSegments(line: string): ParsedWine[] {
  const segments: ParsedWine[] = []
  const starts: number[] = []
  VINTAGE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = VINTAGE_RE.exec(line)) !== null) {
    starts.push(m.index)
  }
  if (starts.length === 0) return segments

  for (let i = 0; i < starts.length; i++) {
    const chunk = line.slice(starts[i], starts[i + 1] ?? line.length).trim()
    const vm = chunk.match(/^(NV|19[5-9]\d|20\d{2})\s+/i)
    if (!vm) continue

    const vintage = vm[1].toUpperCase()
    const rest = chunk.slice(vm[0].length)
    const pm = rest.match(/\s(\d{1,3})\s*$/)
    if (!pm) continue

    const priceNum = Number(pm[1])
    // Glass pours on this menu are $8–$99; skip years/prices that aren't menu pricing.
    if (priceNum < 8 || priceNum > 99) continue

    const name = rest.slice(0, rest.length - pm[0].length).replace(/[,\s]+$/, '').trim()
    if (name.length < 4) continue
    // Reject if the "name" is really a category header fragment.
    if (isSectionHeaderLine(name)) continue

    segments.push({ vintage, name, price: pm[1], description: [] })
  }
  return segments
}

/** True when every word on the line is a known menu section label. */
function isSectionHeaderLine(line: string): boolean {
  if (/\b(NV|19[5-9]\d|20\d{2})\b/i.test(line)) return false

  const words = line
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0 || words.length > 6) return false
  return words.every((w) => SECTION_WORDS.has(w))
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

/**
 * Turn raw OCR text into discrete wine entries before scoring.
 * Only lines matching vintage → name → price become wines; everything else
 * is either skipped (headers) or attached as description.
 */
export function parseMenuWines(menuText: string): ParsedWine[] {
  const wines: ParsedWine[] = []
  let recentBatch: ParsedWine[] = []

  for (const raw of menuText.split('\n')) {
    const line = cleanLine(raw)
    if (line.length < 3 || isMostlyGarbage(line)) continue
    if (FOOD_RE.test(line) || /\bcorkage\b/i.test(line)) continue
    if (isSectionHeaderLine(line)) continue

    const segments = extractWineSegments(line)

    if (segments.length > 0) {
      recentBatch = segments
      for (const seg of segments) wines.push(seg)
      continue
    }

    if (recentBatch.length > 0 && isDetailLine(line)) {
      const parts = splitDetailLine(line)
      const assigned =
        parts.length === recentBatch.length
          ? parts
          : parts.length > recentBatch.length
            ? mergeParts(parts, recentBatch.length)
            : [line]
      assigned.forEach((p, i) => recentBatch[i].description.push(p))
      recentBatch = []
    }
  }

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
    let fallback = false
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
        fallback = true
        const grape = varietalHit?.[0].replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        if (grape && tried.some((w) => containsPhrase(w.varietal, varietalHit![0]))) {
          reasons.push(`You haven't rated a ${grape} yet`)
        } else if (!cellarWine) {
          reasons.push(grape ? `No ${grape} in your cellar yet — an adventure` : 'New territory for your cellar')
        }
      }
      if (regionHit && lovedRegions.has(regionHit)) {
        score += 5
        fallback = false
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
      scanned: wine,
      fallback: fallback || undefined,
    })
  }

  return matches.sort((a, b) => b.score - a.score)
}

/**
 * No wine on the list got a real score from the cellar or the quiz, so the order
 * means nothing: no percentages, no top pick (#493).
 */
export function isUnranked(matches: readonly MenuMatch[]): boolean {
  return matches.length > 0 && matches.every((m) => m.fallback)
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
 * Unranked results, ranked now that the quiz was taken or the cellar has loaded.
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
