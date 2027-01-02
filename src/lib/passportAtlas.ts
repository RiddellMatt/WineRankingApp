import type { FriendCellarSnapshot, PersonalPassport } from './explorerStats'
import { wineCount } from './insightGroups'
import type { JourneyProgress } from './journeys'
import { countBy, countDrinkLocations, countOriginCombos, countRegions, wineOriginCountry, type CountEntry } from './wineGeo'
import { triedWines } from './wishlist'
import type { Wine } from '../types'

export interface CountryStamp {
  country: string
  flag: string
  count: number
  /** When the first wine from there was tried: what the stamp is dated. */
  firstAt: number
  /** That first wine's type: the colour of the ink. */
  firstType: string
  /** Its place in the order they were earned, so a stamp keeps its shape as others join. */
  order: number
}

/** The day it was tried, or the day it was logged when no day was given. */
export function triedAt(wine: Pick<Wine, 'triedOn' | 'addedAt'>): number {
  const day = wine.triedOn ? new Date(`${wine.triedOn}T12:00:00`).getTime() : NaN
  return Number.isNaN(day) ? wine.addedAt : day
}

/** The date as a stamp carries it, and as the wines inside it do. */
export const stampDay = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** One stamp per country, the newest first. */
export function buildCountryStamps(wines: Wine[]): CountryStamp[] {
  const groups = new Map<string, Wine[]>()
  for (const wine of triedWines(wines)) {
    const country = wineOriginCountry(wine)
    if (country) groups.set(country, [...(groups.get(country) ?? []), wine])
  }
  return [...groups.entries()]
    .map(([country, from]) => {
      const first = from.reduce((a, b) => ((triedAt(b) - triedAt(a) || b.addedAt - a.addedAt) < 0 ? b : a))
      return { country, flag: countryFlag(country), count: from.length, firstAt: triedAt(first), firstType: first.type }
    })
    .sort((a, b) => a.firstAt - b.firstAt || a.country.localeCompare(b.country))
    .map((stamp, order) => ({ ...stamp, order }))
    .reverse()
}

/** Every country `wineOriginCountry` can answer. */
const FLAGS: Record<string, string> = {
  Albania: '🇦🇱',
  Algeria: '🇩🇿',
  Argentina: '🇦🇷',
  Armenia: '🇦🇲',
  Australia: '🇦🇺',
  Austria: '🇦🇹',
  Azerbaijan: '🇦🇿',
  Belgium: '🇧🇪',
  Bolivia: '🇧🇴',
  'Bosnia and Herzegovina': '🇧🇦',
  Brazil: '🇧🇷',
  Bulgaria: '🇧🇬',
  Canada: '🇨🇦',
  Chile: '🇨🇱',
  China: '🇨🇳',
  Croatia: '🇭🇷',
  Cyprus: '🇨🇾',
  'Czech Republic': '🇨🇿',
  Denmark: '🇩🇰',
  Egypt: '🇪🇬',
  Ethiopia: '🇪🇹',
  France: '🇫🇷',
  Georgia: '🇬🇪',
  Germany: '🇩🇪',
  Greece: '🇬🇷',
  Hungary: '🇭🇺',
  India: '🇮🇳',
  Israel: '🇮🇱',
  Italy: '🇮🇹',
  Japan: '🇯🇵',
  Kosovo: '🇽🇰',
  Lebanon: '🇱🇧',
  Luxembourg: '🇱🇺',
  Malta: '🇲🇹',
  Mexico: '🇲🇽',
  Moldova: '🇲🇩',
  Montenegro: '🇲🇪',
  Morocco: '🇲🇦',
  Netherlands: '🇳🇱',
  'New Zealand': '🇳🇿',
  'North Macedonia': '🇲🇰',
  Peru: '🇵🇪',
  Poland: '🇵🇱',
  Portugal: '🇵🇹',
  Romania: '🇷🇴',
  Russia: '🇷🇺',
  Serbia: '🇷🇸',
  Slovakia: '🇸🇰',
  Slovenia: '🇸🇮',
  'South Africa': '🇿🇦',
  Spain: '🇪🇸',
  Sweden: '🇸🇪',
  Switzerland: '🇨🇭',
  Syria: '🇸🇾',
  Thailand: '🇹🇭',
  Tunisia: '🇹🇳',
  Turkey: '🇹🇷',
  Ukraine: '🇺🇦',
  'United Kingdom': '🇬🇧',
  'United States': '🇺🇸',
  Uruguay: '🇺🇾',
}

export const countryFlag = (country: string) => FLAGS[country] ?? '🌍'

const winesLeft = (journey: JourneyProgress) => Math.max(journey.requiredWines - journey.current, 0)

/**
 * Journeys with the finished ones first, then the closest to done. Two as close
 * as each other go by the wine tried last, so the one being worked on leads.
 */
export function sortJourneys(journeys: JourneyProgress[]): JourneyProgress[] {
  const latest = (journey: JourneyProgress) => Math.max(0, ...journey.matchingWines.map(triedAt))
  return [...journeys].sort(
    (a, b) =>
      Number(b.completed) - Number(a.completed) || winesLeft(a) - winesLeft(b) || latest(b) - latest(a),
  )
}

/** The open journey that takes the fewest wines to finish. */
export function pickActiveJourney(journeys: JourneyProgress[]): JourneyProgress | null {
  return sortJourneys(journeys).find((journey) => !journey.completed) ?? null
}

/** "One more Pinot Noir finishes Pinot Noir Path." */
export function journeyNextStep(journey: JourneyProgress): string {
  const left = winesLeft(journey)
  const words = ['', 'One', 'Two', 'Three', 'Four', 'Five']
  const amount = `${words[left] ?? left}${journey.current > 0 ? ' more' : ''}`
  const noun = left === 1 ? 'wine' : 'wines'
  // The description knows which places take "the": the Douro, the Mosel.
  const place = journey.description.replace(/^Log \d+ tried wines from /, '')
  const what = journey.matchOn === 'grape' ? `${journey.regionLabel}${left === 1 ? '' : ' wines'}` : `${noun} from ${place}`
  return `${amount} ${what} ${left === 1 ? 'finishes' : 'finish'} ${journey.title}`
}

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

const THE = new Set(['United States', 'United Kingdom', 'Netherlands', 'Czech Republic', 'District of Columbia'])
/** A place as it reads in a sentence: "the United States". */
const inSentence = (place: string) => (THE.has(place) ? `the ${place}` : place)

/** Every wine there is, as it reads in a sentence. */
export const allWines = (count: number) =>
  count === 1 ? 'your 1 wine' : count === 2 ? 'both of your wines' : `all ${count} of your wines`

const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`
const regionCount = (count: number) => (count === 1 ? '1 region' : `${count} regions`)

/**
 * Tried wines by place and type. A wine whose country we don't know counts under its own
 * region, written as in the list below the heading, so the claim can't pass over it (#1013).
 */
function countKinds(wines: Wine[]): CountEntry[] {
  return countBy(triedWines(wines), (wine) => {
    const place = wineOriginCountry(wine) ?? countRegions([wine])[0]?.label
    return place ? `${place} · ${wine.type}` : null
  })
}

/** What is logged most. No claim from one wine; a tie names both, or nobody. */
function mostLogged(combos: CountEntry[]): { heading: string; count: number; tied: boolean } | null {
  const count = combos[0]?.count ?? 0
  const top = combos.filter((combo) => combo.count === count)
  if (count < 2 || top.length > 2) return null
  const kinds = top.map(({ label }) => {
    const split = label.lastIndexOf(' · ')
    return `${label.slice(split + 3).toLowerCase()} wine from ${inSentence(label.slice(0, split))}`
  })
  const tied = kinds.length === 2
  return { heading: capital(tied ? `${kinds.join(' and ')} are level` : `${kinds[0]} is what you log most`), count, tied }
}

export interface PassportSummary {
  heading: string
  note: string
}

/** Where the wines come from: the kind logged most, and how many wines and regions that rests on. */
export function originsSummary({ regions, totalTried }: PersonalPassport, wines: Wine[]): PassportSummary {
  const placed = regions.reduce((sum, region) => sum + region.count, 0)
  if (placed === 0) {
    return {
      heading: totalTried === 1 ? 'Your wine has no region yet' : 'Your wines have no region yet',
      note: 'Add the region when you log a wine and it shows here.',
    }
  }
  const from = regions.length === 1 ? inSentence(regions[0]!.label) : regionCount(regions.length)
  // "All 24 come from 24 regions" reads like a mistake.
  const apart = placed > 1 && regions.length === placed
  const allApart = 'Every wine is from a different region.'
  const top = mostLogged(countKinds(wines))
  if (!top) {
    if (placed === totalTried) {
      return {
        heading: totalTried === 1 ? `Your wine comes from ${from}` : `Your wines come from ${from}`,
        note: apart ? allApart : `From ${allWines(totalTried)}.`,
      }
    }
    return {
      heading: apart ? `${placed} wines, each from a different region` : `${wineCount(placed)} from ${from}`,
      note: totalTried - placed === 1 ? 'Your other wine has no region.' : `Your other ${totalTried - placed} wines have no region.`,
    }
  }
  if (top.count === totalTried) {
    return { heading: top.heading, note: `${capital(allWines(totalTried))}, ${apart ? 'each from a different region' : `from ${from}`}.` }
  }
  const share = top.tied ? `${top.count} wines each, of your ${totalTried}.` : `${top.count} of your ${totalTried} wines.`
  let rest: string
  if (placed === totalTried) rest = apart ? allApart : `All ${totalTried} come from ${from}.`
  else rest = apart ? `The ${placed} with a region each come from a different one.` : `The ${placed} with a region come from ${from}.`
  return { heading: top.heading, note: `${share} ${rest}` }
}

/** "One wine each from Alsace, Burgundy and 18 more": the names, without the country when that is still clear. */
export function singleRegions(regions: CountEntry[], shown: number): string {
  const short = regions.map(({ label }) => label.split(',')[0]!)
  const names = new Set(short).size === short.length ? short : regions.map(({ label }) => label)
  const more = names.length - shown
  return listed(more > 0 ? [...names.slice(0, shown), `${more} more`] : names)
}

/** Where they were drunk. A place is only said to lead when it is ahead. */
export function drankSummary({ drinkLocations, totalTried }: PersonalPassport, wines: Wine[]): PassportSummary {
  const known = drinkLocations.reduce((sum, place) => sum + place.count, 0)
  const unknown = totalTried - known
  const blank = triedWines(wines).filter((wine) => !wine.purchasedAt?.trim()).length
  const top = drinkLocations[0]
  if (!top) {
    return {
      heading: totalTried === 1 ? 'Where did you drink it?' : 'Where did you drink them?',
      note:
        blank === totalTried
          ? 'Add “Where you drank it” to a wine and the place shows here.'
          : 'Add the city to “Where you drank it” and the place shows here.',
    }
  }
  const place = inSentence(top.label)
  let heading: string
  if (drinkLocations.length > 1) {
    heading =
      top.count > drinkLocations[1]!.count
        ? `You drank ${top.count} of ${known} in ${place}`
        : `You’ve had wine in ${drinkLocations.length} places`
  } else if (unknown > 0) heading = `You drank ${known === 1 ? 'one' : known} in ${place}`
  else heading = `You drank ${known === 1 ? 'it' : known === 2 ? 'both' : `all ${known}`} in ${place}`

  if (unknown === 0) return { heading, note: `From ${allWines(known)}.` }
  const more = `${unknown} more ${unknown === 1 ? 'wine' : 'wines'}`
  return {
    heading,
    note:
      blank === unknown
        ? `${more} ${unknown === 1 ? 'doesn’t' : 'don’t'} say where.`
        : `${more} ${unknown === 1 ? 'has' : 'have'} no place, or one we can’t match.`,
  }
}

export interface FriendComparison {
  /** With the numbers behind it, for the person reading. */
  line: string
  /** For the message sent to someone else. Empty when nobody is ahead. */
  share: string
}

/**
 * How the person stands against their friends: what they lead on, or the
 * smallest gap to close. Being level is said as being level, never as a lead.
 */
export function compareWithFriends(wines: Wine[], friends: FriendCellarSnapshot[]): FriendComparison | null {
  if (friends.length === 0) return null
  const tried = triedWines(wines)
  const combo = countOriginCombos(tried)[0]?.label
  // `most` follows "have" or "has", and so does what `has` answers. `share` follows "I lead my friends on".
  const measures: { most: string; share: string; has: (count: number) => string; count: (list: Wine[]) => number }[] = [
    { most: 'the most wines', share: 'wines logged', has: (n) => `logged ${wineCount(n)}`, count: (list) => list.length },
    {
      most: 'the most countries',
      share: 'origin countries',
      has: (n) => `wines from ${n} ${n === 1 ? 'country' : 'countries'}`,
      count: (list) => new Set(list.map(wineOriginCountry).filter(Boolean)).size,
    },
    {
      most: 'had wine in the most places',
      share: 'places I’ve had wine',
      has: (n) => `had wine in ${n} ${n === 1 ? 'place' : 'places'}`,
      count: (list) => countDrinkLocations(list).length,
    },
  ]
  if (combo) {
    const [country, type] = combo.split(' · ')
    const kind = `${type!.toLowerCase()} wine from ${inSentence(country!)}`
    const has = (n: number) => `logged ${n} ${type!.toLowerCase()} ${n === 1 ? 'wine' : 'wines'} from ${inSentence(country!)}`
    measures.push({ most: `the most ${kind}`, share: kind, has, count: (list) => countOriginCombos(list).find((entry) => entry.label === combo)?.count ?? 0 })
  }
  const rows = measures.map(({ most, share, has, count }) => {
    const counts = friends.map((friend) => ({ name: friend.name, count: count(friend.tried) }))
    const best = Math.max(...counts.map((friend) => friend.count))
    const names = counts.filter((friend) => friend.count === best).map((friend) => friend.name).sort((a, b) => a.localeCompare(b))
    const you = count(tried)
    return {
      most, share, has, you, best, gap: best - you,
      who: names.length > 2 ? `${names[0]} and ${names.length - 1} others` : listed(names),
      each: names.length > 1 ? ' each' : '',
    }
  })

  const lead = rows.find((row) => row.gap < 0)
  if (lead) {
    return {
      line: `You have ${lead.most}: ${lead.you}, then ${lead.who} with ${lead.best}${lead.each}.`,
      share: `I lead my friends on ${lead.share}.`,
    }
  }
  const chase = rows.filter((row) => row.gap > 0).sort((a, b) => a.gap - b.gap)[0]
  if (chase) {
    return {
      line: `${chase.who} ${chase.each ? 'have' : 'has'} ${chase.most}: ${chase.best}${chase.each} to your ${chase.you}.`,
      share: `${chase.who} ${chase.each ? 'have' : 'has'} ${chase.has(chase.best)}${chase.each} to my ${chase.you}.`,
    }
  }
  if (tried.length === 0) return { line: 'None of you has logged a wine yet.', share: '' }
  return { line: friends.length === 1 ? `You’re level with ${friends[0]!.name} so far.` : 'You share the lead with your friends so far.', share: '' }
}
