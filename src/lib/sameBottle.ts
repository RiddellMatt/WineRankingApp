import type { Wine, WineType } from '../types'
import { wineEnjoyment } from './ranking'
import {
  STYLE_NAMES, isIdentifyingWord, readPieces, realGrapes, sameWord, sumUp, tellingWords, unknownPlaces, wineWords,
  withoutFiller,
  type NameParts, type Piece,
} from './wineWords'

/**
 * "Is this the wine in your cellar?" for menu lines and shelf labels (#404).
 *
 * 1. Nothing in the two names may disagree: maker, grape, place, colour, cuvée.
 * 2. A shared cuvée name ("Tignanello") settles it, even if one side leaves out the maker.
 * 3. With only the maker in common, both names must say the same kind of thing:
 *    Ruffino Prosecco (a place) and Ruffino Pinot Grigio (a grape) are two wines.
 *
 * When unsure the answer is no: a missed match is scored as a new wine, a wrong
 * one tells people they rated something they never had. Vintage doesn't matter
 * here: `sameBottleFinder` uses it to pick between bottles.
 */

interface BottleText {
  winery?: string
  name: string
}

const has = (words: readonly string[], word: string) => words.some((w) => sameWord(w, word))
const hasAll = (words: readonly string[], wanted: readonly string[]) => wanted.every((word) => has(words, word))
const overlap = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some((id) => b.has(id))

function hasPhrase(words: readonly string[], phrase: readonly string[]): boolean {
  return words.some((_, at) => phrase.every((word, i) => words[at + i] != null && sameWord(words[at + i]!, word)))
}

/** A winery or name as words, with and without filler ("chateau margaux", "margaux"). */
interface Words {
  all: string[]
  telling: string[]
}

/** A maker's name. Inside one of the `notIn` names it isn't that maker: "Ridge" in "Iron Ridge". */
interface MakerName {
  words: readonly string[]
  notIn?: readonly string[]
}

/** Different makers whose names read as one, by a shared word or one letter (#432). */
const LOOKALIKE_MAKERS: readonly (readonly [MakerName, MakerName])[] = [
  [{ words: ['stags', 'leap', 'winery'] }, { words: ['stags', 'leap', 'wine', 'cellars'] }],
  [{ words: ['ridge'], notIn: ['iron', 'ridge'] }, { words: ['iron', 'ridge'] }],
  [{ words: ['domaine', 'drouhin'] }, { words: ['joseph', 'drouhin'] }],
  [{ words: ['columbia', 'winery'] }, { words: ['columbia', 'crest'] }],
  [{ words: ['chandon'], notIn: ['moet', 'chandon'] }, { words: ['moet', 'chandon'] }],
  [{ words: ['merlin'] }, { words: ['berlin'] }],
  // Müller-Thurgau with a misread letter is a grape, not Miller.
  [{ words: ['miller'], notIn: ['miller', 'thurgau'] }, { words: ['muller'] }],
]

interface Bottle {
  /** No words when there is no producer. */
  producer: Words
  /** The producer is only grape or region words, so just its whole phrase names it. */
  generic: boolean
  name: Words
  /** The name without its own producer's words. */
  pieces: Piece[]
  parts: NameParts
  /** The name says a place, even one that is also in the producer: Marchesi di Barolo's Barolo. */
  namesPlace: boolean
  /** The wine is called what its maker is: Opus One, Château Talbot. */
  namedAfterMaker: boolean
  /** Which maker of each look-alike pair the winery and name give: 0 or 1, null for neither or both. */
  lookalikes: (0 | 1 | null)[]
}

function readWords(text: string): Words {
  const all = wineWords(text)
  return { all, telling: withoutFiller(all) }
}

/** How many times the words hold a phrase, spelled exactly. */
const countExact = (words: readonly string[], phrase: readonly string[]) =>
  words.filter((_, at) => phrase.every((word, i) => words[at + i] === word)).length

function readLookalikes(words: readonly string[]): Bottle['lookalikes'] {
  const gives = ({ words: maker, notIn }: MakerName) => countExact(words, maker) > (notIn ? countExact(words, notIn) : 0)
  return LOOKALIKE_MAKERS.map(([first, second]) => {
    const isFirst = gives(first)
    return isFirst === gives(second) ? null : isFirst ? 0 : 1
  })
}

const without = (pieces: Piece[], producer: readonly string[]) =>
  pieces.filter((piece) => !hasAll(producer, piece.words))

function readBottle({ winery = '', name }: BottleText, places: readonly string[]): Bottle {
  let producer = readWords(winery)
  let words = readWords(name)
  const generic = readPieces(producer.telling, [], true).every((piece) => piece.kind !== 'rest' && piece.kind !== 'sweetness')
  // "Napa Valley" or "Barolo" in the winery field is a place, not a producer.
  if (generic && producer.all.length === producer.telling.length) {
    words = readWords(`${winery} ${name}`)
    producer = { all: [], telling: [] }
  }
  const all = readPieces(words.telling, places)
  const pieces = without(all, producer.telling)
  return {
    producer,
    generic,
    name: words,
    pieces,
    parts: sumUp(pieces),
    namesPlace: all.some((piece) => piece.kind === 'region'),
    namedAfterMaker: producer.all.length > 0 && hasPhrase(words.all, producer.all),
    lookalikes: readLookalikes([...producer.all, ...words.all]),
  }
}

const isNamedIn = (bottle: Bottle, text: Words) =>
  bottle.generic ? hasPhrase(text.all, bottle.producer.all) : hasAll(text.telling, bottle.producer.telling)

/** True or false when both names give the maker, null when one leaves it out. */
function sameProducer(a: Bottle, b: Bottle): boolean | null {
  if (a.lookalikes.some((maker, i) => maker != null && b.lookalikes[i] != null && maker !== b.lookalikes[i])) return false
  const aKnown = a.producer.telling.length > 0
  const bKnown = b.producer.telling.length > 0
  if (aKnown && bKnown) return isNamedIn(a, b.producer) || isNamedIn(b, a.producer)
  if (aKnown && isNamedIn(a, b.name)) return true
  if (bKnown && isNamedIn(b, a.name)) return true
  return null
}

/** The other side's producer is no part of the wine's own name either: "Caymus Cabernet" from Caymus. */
function partsBeside(bottle: Bottle, other: Bottle): NameParts {
  const pieces = without(bottle.pieces, other.producer.telling)
  return pieces.length === bottle.pieces.length ? bottle.parts : sumUp(pieces)
}

const PLAIN_COLOURS: readonly WineType[] = ['Red', 'White', 'Rosé']

/** Brut, Extra Dry and Dry are often left out. Demi-Sec is a different wine. */
function sweetnessAgrees(a: readonly string[], b: readonly string[]): boolean {
  if (a.length > 0 && b.length > 0) return hasAll(a, b) && hasAll(b, a)
  return [...a, ...b].every((word) => word === 'brut' || word === 'extra' || word === 'dry')
}

/** A colour one side states has to be the other's, as far as the other's is known. */
function coloursAgree(a: NameParts, b: NameParts, saved: WineType): boolean {
  const type = PLAIN_COLOURS.includes(saved) ? saved : null
  if (a.colour && a.colour !== (b.colour ?? b.grapeColour)) return false
  if (b.colour && b.colour !== (a.colour ?? type)) return false
  // Brut and Extra Dry are sparkling, whatever the still wine from that maker is.
  if (a.sweetness.length === 0 && b.sweetness.some((word) => word !== 'dry') && (type === 'Red' || type === 'White')) return false
  // "Cloudy Bay" saved as a white isn't their Pinot Noir.
  if (!a.colour && a.grapes.size === 0 && b.grapeColour && type && type !== 'Rosé') {
    if (PLAIN_COLOURS.includes(b.grapeColour) && b.grapeColour !== type) return false
  }
  return true
}

/** A tried wine, read once for a whole menu. */
interface CellarBottle extends Bottle {
  wine: Wine
  /** The saved grape and region, for what the name leaves out. */
  savedGrapes: string[]
  savedRegions: Set<string>
}

/** Places that say a wine sparkles, so Lumina Prosecco isn't Lumina Pinot Grigio. */
const SPARKLING_STYLES = ['prosecco', 'champagne', 'cava', 'cremant', 'franciacorta']

const fizz = (parts: NameParts) => SPARKLING_STYLES.filter((style) => parts.regions.has(style))

/** One name gives a grape, the other only a sparkling style. */
function grapeAgainstFizz(a: NameParts, b: NameParts): boolean {
  return realGrapes(a).length > 0 && fizz(a).length === 0 && realGrapes(b).length === 0 && fizz(b).length > 0
}

/** The menu says Prosecco and the saved name doesn't: was a sparkling wine saved? A grape doesn't say. */
function savedAsFizz(mine: CellarBottle, a: NameParts, b: NameParts): boolean {
  const styles = fizz(b)
  if (styles.length === 0 || fizz(a).length > 0) return true
  return mine.wine.type === 'Sparkling' || a.sweetness.includes('brut') || styles.some((style) => mine.savedRegions.has(style))
}

/** One maker's bottles from these two valleys are different wines: Silver Oak sells a Cabernet from each. */
const NAPA = 'napa valley'
const ALEXANDER = 'alexander valley'

/** The saved name gives no place, and the region saved is the other of the two valleys. */
function savedElsewhere(mine: CellarBottle, b: NameParts): boolean {
  if (mine.namesPlace) return false
  const only = (place: string, other: string) => mine.savedRegions.has(place) && !mine.savedRegions.has(other) && b.regions.has(other)
  return only(NAPA, ALEXANDER) || only(ALEXANDER, NAPA)
}

/** A word only one maker's wine would use, so not from a style name ("Black Label"). */
export function hasOwnWord(rest: readonly string[], name: readonly string[]): boolean {
  const own = rest.filter(isIdentifyingWord)
  if (own.length === 0) return false
  const styled = STYLE_NAMES.filter((style) => hasPhrase(name, style)).flat()
  return own.some((word) => !has(styled, word))
}

/** Same maker and nothing disagrees: do both names say enough to be the same wine? */
function saysTheSame(mine: CellarBottle, a: NameParts, b: NameParts): boolean {
  const menuGrapes = realGrapes(b)
  if (realGrapes(a).length > 0) return menuGrapes.length > 0
  if (menuGrapes.length > 0) {
    if (mine.namesPlace && b.regions.size === 0) return false
    if (mine.savedGrapes.length > 0) return true // the caller has checked that it is this one
    return a.regions.size > 0 || a.colour != null || b.colour != null || mine.wine.type === b.grapeColour
  }
  // No grape on either side.
  const shareWord = a.rest.length > 0 || (a.colour != null && b.colour != null) || (a.sweetness.length > 0 && b.sweetness.length > 0)
  if (a.regions.size > 0) return b.regions.size > 0 || shareWord
  if (b.regions.size > 0) {
    if (mine.namedAfterMaker) return true
    if (mine.savedRegions.size > 0) return overlap(mine.savedRegions, b.regions)
    return shareWord && !mine.namesPlace
  }
  return true
}

function isSameBottle(mine: CellarBottle, theirs: Bottle): boolean {
  const maker = sameProducer(mine, theirs)
  if (maker === false) return false
  const a = partsBeside(mine, theirs)
  const b = partsBeside(theirs, mine)

  if (!hasAll(a.rest, b.rest) || !hasAll(b.rest, a.rest)) return false
  if (a.grapes.size > 0 && b.grapes.size > 0) {
    if (a.grapes.size !== b.grapes.size || [...a.grapes].some((grape) => !b.grapes.has(grape))) return false
  }
  if (a.regions.size > 0 && b.regions.size > 0 && !overlap(a.regions, b.regions)) return false
  if (!sweetnessAgrees(a.sweetness, b.sweetness) || !coloursAgree(a, b, mine.wine.type)) return false
  if (grapeAgainstFizz(a, b) || grapeAgainstFizz(b, a)) return false
  if (!savedAsFizz(mine, a, b) || savedElsewhere(mine, b)) return false

  // A grape only the menu gives has to be one of those saved, even beside a cuvée name.
  const menuGrapes = realGrapes(b)
  if (realGrapes(a).length === 0 && menuGrapes.length > 0 && mine.savedGrapes.length > 0) {
    if (!mine.savedGrapes.some((grape) => b.grapes.has(grape))) return false
  }

  if (maker === true) return a.rest.some(isIdentifyingWord) || saysTheSame(mine, a, b)
  return hasOwnWord(a.rest, mine.name.telling)
}

export interface CellarMatch {
  /** The bottle to speak about: rated before unrated, then the menu's vintage, then the one added last. */
  wine: Wine
  /** The cellar has the menu's vintage, or one of the two is not known. */
  hasVintage: boolean
}

/** Every tried wine a menu line is, newest first. Reads each bottle once, and each line once. */
export function sameBottleMatcher(cellar: readonly Wine[]): (menu: BottleText) => Wine[] {
  // Many bottles share a grape or a region.
  const read = new Map<string, NameParts>()
  const saved = (text = '') => {
    let parts = read.get(text)
    if (!parts) read.set(text, (parts = sumUp(readPieces(tellingWords(text)))))
    return parts
  }
  const bottles = cellar
    .filter((wine) => wine.status !== 'wishlist' && wine.name.trim())
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((wine) => {
      const places = unknownPlaces(wine.region ?? '')
      const bottle: CellarBottle = {
        ...readBottle(wine, places),
        wine,
        savedGrapes: realGrapes(saved(wine.varietal)),
        savedRegions: new Set([...saved(wine.region).regions, ...places]),
      }
      return { bottle, places, placesKey: places.join('|') }
    })
  return (menu) => {
    if (!menu.name.trim()) return []
    // Read again only for a saved region the word lists don't know.
    const readings = new Map<string, Bottle>()
    return bottles
      .filter(({ bottle, places, placesKey }) => {
        let theirs = readings.get(placesKey)
        if (!theirs) readings.set(placesKey, (theirs = readBottle(menu, places)))
        return isSameBottle(bottle, theirs)
      })
      .map(({ bottle }) => bottle.wine)
  }
}

/** Finds the tried wine a menu line is. */
export function sameBottleFinder(
  cellar: readonly Wine[],
): (menu: BottleText & { vintage?: number | null }) => CellarMatch | undefined {
  const match = sameBottleMatcher(cellar)
  return (menu) => {
    const same = match(menu)
    if (same.length === 0) return undefined
    const rated = same.filter((wine) => wineEnjoyment(wine) > 0)
    const pick = rated.length > 0 ? rated : same
    return {
      wine: pick.find((wine) => menu.vintage != null && wine.vintage === menu.vintage) ?? pick[0]!,
      hasVintage: menu.vintage == null || same.some((wine) => wine.vintage == null || wine.vintage === menu.vintage),
    }
  }
}
