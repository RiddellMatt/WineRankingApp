import { lookupTaste } from '../tasteData'
import type { RankingPreference, Wine, WineType } from '../types'
import { foldText } from './menuWords'
import { compositeScore } from './ranking'
import type { TastePrior } from './tasteQuiz'

/**
 * How menu wines with the same match are put in order (#537): first by whether
 * the person rates reds or whites higher, then by dry or sweet. Each step reads
 * their ratings, and the taste quiz where the ratings can't say. A step neither
 * can answer is skipped, and wines still level after both are all "Top pick".
 */
export interface TiePreference {
  type: 'Red' | 'White' | null
  taste: Sweetness | null
}

export type Sweetness = 'dry' | 'sweet'

/** From here up a wine counts as sweet. The quiz's "A touch sweet" is 40, "Dry but fruity" 15. */
const SWEET_FROM = 40

/** Places and producers, not a style. */
const NAMES = / dry (?:creek|river) /g
const SWEET_WORDS =
  / (?:demi sec|semi (?:sec|secco|seco|sweet|dulce)|off dry|halbtrocken|feinherb|lieblich|kabinett|spatlese|auslese|sweet|doux|moelleux|dolce|dulce|amabile|brachetto|pedro ximenez) /g
const DRY_WORDS = / (?:dry|trocken|gg|grosses gewachs|sec|secco|seco|brut|fino|manzanilla|amontillado|oloroso|sercial) /

/** What the printed words say: "Vouvray Demi-Sec", "Riesling Trocken". Dry wins, as in "Spätlese Trocken". */
function printedSweetness(text: string): Sweetness | null {
  const words = ` ${foldText(text).replace(/[^\p{L}]+/gu, ' ').trim()} `.replace(NAMES, ' ')
  const rest = words.replace(SWEET_WORDS, ' | ')
  if (DRY_WORDS.test(rest)) return 'dry'
  return rest === words ? null : 'sweet'
}

/** A wine with no sign of sweetness counts as dry. Null when not even its type is known. */
export function menuSweetness(printed: string, type: WineType | null, basis: string): Sweetness | null {
  const said = printedSweetness(printed)
  if (said || !type) return said
  return (lookupTaste(basis, '', type).taste.sweetness ?? 0) >= SWEET_FROM ? 'sweet' : 'dry'
}

function ratedSweetness(wine: Wine): Sweetness {
  const own = wine.taste?.sweetness
  if (wine.tasteSource !== 'custom' || own == null) {
    const said = printedSweetness(`${wine.name} ${wine.varietal}`)
    if (said) return said
  }
  return (own ?? lookupTaste(wine.varietal, '', wine.type).taste.sweetness ?? 0) >= SWEET_FROM ? 'sweet' : 'dry'
}

/** The one of two groups that scores higher. Null when either has no wine, or they are level. */
function higher<T extends string>(a: T, b: T, groups: Map<string, number[]>): T | null {
  const [x, y] = [a, b].map((key) => {
    const scores = groups.get(key) ?? []
    return scores.length > 0 ? scores.reduce((sum, s) => sum + s, 0) / scores.length : null
  })
  if (x == null || y == null || Math.abs(x! - y!) < 1e-9) return null
  return x! > y! ? a : b
}

/** `rated` holds only wines with a score. */
export function tiePreference(rated: readonly Wine[], pref: RankingPreference, prior: TastePrior | null): TiePreference {
  const groups = new Map<string, number[]>()
  for (const wine of rated) {
    for (const key of [wine.type, ratedSweetness(wine)]) {
      groups.set(key, [...(groups.get(key) ?? []), compositeScore(wine, pref)])
    }
  }
  const { Red: red, White: white } = prior?.types ?? {}
  const quizType = red == null || white == null || red === white ? null : red > white ? 'Red' : 'White'
  const wanted = prior?.target.sweetness
  const quizTaste = wanted == null ? null : wanted >= SWEET_FROM ? 'sweet' : 'dry'
  return {
    type: higher('Red', 'White', groups) ?? quizType,
    taste: higher('dry', 'sweet', groups) ?? quizTaste,
  }
}

/**
 * Lower comes first; equal is still a tie. Only the type they rate higher gains:
 * a rosé or a sparkling wine is level with the other colour, since red against
 * white says nothing about it.
 */
export function tieRank(preference: TiePreference, type: WineType | null, taste: Sweetness | null): number {
  const wrongType = preference.type != null && type !== preference.type
  const wrongTaste = preference.taste != null && taste !== preference.taste
  return (wrongType ? 2 : 0) + (wrongTaste ? 1 : 0)
}
