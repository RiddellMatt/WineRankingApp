import type { Wine, WineType } from '../types'
import { isIdentifyingWord, nameParts, sameWord, tellingWords, wineWords } from './wineWords'

/**
 * "Is this the wine in your cellar?" for menu lines and shelf labels (#404).
 * Producer and name have to agree; a shared grape or place is never enough.
 * Vintage doesn't matter here: `sameBottleFinder` uses it to pick between bottles.
 */

interface BottleText {
  winery?: string
  name: string
}

const has = (words: readonly string[], word: string) => words.some((w) => sameWord(w, word))
const hasAll = (words: readonly string[], wanted: readonly string[]) => wanted.every((word) => has(words, word))

function hasPhrase(words: readonly string[], phrase: readonly string[]): boolean {
  return words.some((_, at) => phrase.every((word, i) => words[at + i] != null && sameWord(words[at + i]!, word)))
}

/** A winery or name as words, with and without filler ("chateau margaux", "margaux"). */
interface Words {
  all: string[]
  telling: string[]
}

const NO_WORDS: Words = { all: [], telling: [] }

interface Bottle {
  /** No words when there is no producer. */
  producer: Words
  /** The producer is only grape or region words, so just its whole phrase names it. */
  generic: boolean
  name: Words
}

const readWords = (text: string): Words => ({ all: wineWords(text), telling: tellingWords(text) })

function readBottle({ winery = '', name }: BottleText): Bottle {
  const producer = readWords(winery)
  if (producer.telling.length === 0) return { producer: NO_WORDS, generic: false, name: readWords(name) }
  const generic = nameParts(producer.telling, '', true).rest.length === 0
  // "Napa Valley" or "Barolo" in the winery field is a place, not a producer.
  if (generic && producer.all.length === producer.telling.length) {
    return { producer: NO_WORDS, generic: false, name: readWords(`${winery} ${name}`) }
  }
  return { producer, generic, name: readWords(name) }
}

const isNamedIn = (bottle: Bottle, text: Words) =>
  bottle.generic ? hasPhrase(text.all, bottle.producer.all) : hasAll(text.telling, bottle.producer.telling)

/** Both producers known: one contains the other. One known: the other wine's name has it. */
function producersAgree(a: Bottle, b: Bottle): boolean {
  const aKnown = a.producer.telling.length > 0
  const bKnown = b.producer.telling.length > 0
  if (aKnown && bKnown) return isNamedIn(a, b.producer) || isNamedIn(b, a.producer)
  if (aKnown) return isNamedIn(a, b.name)
  if (bKnown) return isNamedIn(b, a.name)
  return true
}

const PLAIN_COLOURS: readonly WineType[] = ['Red', 'White', 'Rosé']

function isSameBottle(cellar: Pick<Wine, 'region' | 'type'>, mine: Bottle, theirs: Bottle): boolean {
  if (!producersAgree(mine, theirs)) return false

  const producer = [...mine.producer.telling, ...theirs.producer.telling]
  const parts = (name: Words) => nameParts(name.telling.filter((word) => !has(producer, word)), cellar.region ?? '')
  const a = parts(mine.name)
  const b = parts(theirs.name)

  if (a.grapes.size > 0 && b.grapes.size > 0) {
    if (a.grapes.size !== b.grapes.size || [...a.grapes].some((grape) => !b.grapes.has(grape))) return false
  }
  if (a.regions.size > 0 && b.regions.size > 0 && ![...a.regions].some((region) => b.regions.has(region))) return false
  if (!hasAll(a.rest, b.rest) || !hasAll(b.rest, a.rest)) return false

  // A colour one side states has to be the other's, as far as the other's is known.
  const type = PLAIN_COLOURS.includes(cellar.type) ? cellar.type : null
  if (a.colour && a.colour !== (b.colour ?? b.grapeColour)) return false
  if (b.colour && b.colour !== (a.colour ?? type)) return false
  // "Cloudy Bay" saved as a white isn't their Pinot Noir.
  if (!a.colour && a.grapes.size === 0 && b.grapeColour && type && type !== 'Rosé') {
    if (PLAIN_COLOURS.includes(b.grapeColour) && b.grapeColour !== type) return false
  }

  return producer.length > 0 || a.rest.some(isIdentifyingWord)
}

/**
 * Finds the tried wine a menu line is: the same vintage when there is one,
 * else the one added last. Reads the cellar once, for a whole menu of lines.
 */
export function sameBottleFinder(
  cellar: readonly Wine[],
): (menu: BottleText & { vintage?: number | null }) => Wine | undefined {
  const bottles = cellar
    .filter((wine) => wine.status !== 'wishlist' && wine.name.trim())
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((wine) => ({ wine, bottle: readBottle(wine) }))
  return (menu) => {
    if (!menu.name.trim()) return undefined
    const theirs = readBottle(menu)
    const same = bottles.filter(({ wine, bottle }) => isSameBottle(wine, bottle, theirs)).map(({ wine }) => wine)
    return same.find((wine) => menu.vintage != null && wine.vintage === menu.vintage) ?? same[0]
  }
}
