import { compositeScore } from './ranking'
import { shownAverage } from './scoreScale'
import { US_STATE_NAMES, wineOriginCountry } from './wineGeo'
import type { RankingPreference, Wine } from '../types'

/** Wines grouped by type, country or grape on Stats. */
export interface GroupDatum {
  label: string
  count: number
  /** How many of them have a score: what the average rests on. */
  rated: number
  /** As shown, so what is compared is what people see. 0 without a score. */
  avg: number
  wines: Wine[]
}

export const wineCount = (count: number) => (count === 1 ? '1 wine' : `${count} wines`)

/** "10 wines", or how many of them the average rests on when that is fewer. */
export const countText = ({ count, rated }: { count: number; rated: number }) =>
  `${wineCount(count)}${rated < count ? `, ${rated} scored` : ''}`

// "Georgia" alone means the country.
const US_STATES = new Set(US_STATE_NAMES.map(([name]) => name).filter((name) => name !== 'georgia'))

/** The country on Stats, where a US state is also enough. Passport and challenges keep their own rule (#1050). */
export function statsCountry(wine: Pick<Wine, 'region'>): string | null {
  const region = wine.region.trim().toLowerCase()
  const last = region.slice(region.lastIndexOf(',') + 1).trim()
  return wineOriginCountry(wine) ?? (US_STATES.has(last) ? 'United States' : null)
}

/** The spelling used most; on a tie, one that isn't all capitals or all small letters. */
function commonSpelling(spellings: string[]): string {
  const uses = new Map<string, number>()
  for (const spelling of spellings) uses.set(spelling, (uses.get(spelling) ?? 0) + 1)
  const plain = (text: string) => Number(text === text.toUpperCase() || text === text.toLowerCase())
  return [...uses.keys()].sort((a, b) => uses.get(b)! - uses.get(a)! || plain(a) - plain(b) || a.localeCompare(b))[0]!
}

/** Scored wines a group needs before it gets a figure or a place in a list. */
export const GROUP_MIN_RATED = 2
/** Wines, and scored wines in each group compared, before a headline claims anything. */
export const CLAIM_MIN = 3

/** Most wines first, then by name; capitals and outer spaces don't split a group. Wines without the fact are counted in `leftOut`. */
export function groupWines(
  wines: Wine[],
  key: (wine: Wine) => string | null,
  rankingPreference: RankingPreference,
): { groups: GroupDatum[]; leftOut: number } {
  const byName = new Map<string, { spellings: string[]; members: Wine[] }>()
  let leftOut = 0
  for (const wine of wines) {
    const label = key(wine)?.trim()
    if (!label) {
      leftOut += 1
      continue
    }
    const group = byName.get(label.toLowerCase()) ?? { spellings: [], members: [] }
    group.spellings.push(label)
    group.members.push(wine)
    byName.set(label.toLowerCase(), group)
  }
  const groups = [...byName.values()]
    .map(({ spellings, members }) => {
      const scores = members.map((wine) => compositeScore(wine, rankingPreference)).filter((score) => score > 0)
      return {
        label: commonSpelling(spellings),
        count: members.length,
        rated: scores.length,
        avg: scores.length === 0 ? 0 : shownAverage(scores.reduce((sum, score) => sum + score, 0) / scores.length),
        wines: members,
      }
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return { groups, leftOut }
}

/** The groups that get a figure, in the order they are listed. */
export const listedGroups = (groups: GroupDatum[]) => groups.filter((group) => group.rated >= GROUP_MIN_RATED)

/**
 * The group with the most wines, when one has: more than the next would have if
 * every wine whose group isn't known were its own. It has to be in the list
 * under the headline too.
 */
export function mostDrunk(groups: GroupDatum[], leftOut = 0): string | null {
  const [first, second] = groups
  if (!first || first.count < CLAIM_MIN || first.rated < GROUP_MIN_RATED) return null
  return first.count > (second?.count ?? 0) + leftOut ? first.label : null
}

/** "10 more countries with one scored wine each, and 1 with none." What the list leaves out. */
export function notListed(groups: GroupDatum[], one: string, many: string): string {
  const single = groups.filter((group) => group.rated === 1).length
  const none = groups.filter((group) => group.rated === 0).length
  const noun = (count: number) => (count === 1 ? one : many)
  if (single === 0 && none === 0) return ''
  if (single === 0) return `${none} more ${noun(none)} with no scored wine.`
  const counted = `${single} more ${noun(single)} with one scored wine${single === 1 ? '' : ' each'}`
  return none === 0 ? `${counted}.` : `${counted}, and ${none} with none.`
}

/** The parts of the type bar that are named, at most, and the share that earns a name. */
const MIX_NAMED = 3
const MIX_MIN_SHARE = 0.15

/** The cellar's mix: the big types by name, the rest together as "Other". */
export function typeMix(groups: GroupDatum[]): { label: string; count: number }[] {
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  const named = groups.filter((group, i) => i < MIX_NAMED && group.count / total >= MIX_MIN_SHARE)
  const rest = groups.slice(named.length)
  const parts = named.map(({ label, count }) => ({ label, count }))
  if (rest.length === 0) return parts
  return [...parts, { label: rest.length === 1 ? rest[0]!.label : 'Other', count: rest.reduce((sum, group) => sum + group.count, 0) }]
}

const ADJECTIVES: Record<string, string> = {
  Argentina: 'Argentine', Australia: 'Australian', Austria: 'Austrian', Canada: 'Canadian', Chile: 'Chilean',
  France: 'French', Georgia: 'Georgian', Germany: 'German', Greece: 'Greek', Hungary: 'Hungarian', Italy: 'Italian',
  'New Zealand': 'New Zealand', Portugal: 'Portuguese', 'South Africa': 'South African', Spain: 'Spanish',
  'United States': 'American',
}

/** "French wine", or "wine from Lebanon" for a country without a word here. */
export const countryWine = (country: string) =>
  ADJECTIVES[country] ? `${ADJECTIVES[country]} wine` : `wine from ${country}`
