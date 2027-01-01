import { containsPhrase } from '../textMatch'
import type { MenuMatch } from '../menuMatch'
import type { RankingPreference, Wine } from '../types'
import { formatMenuWineLine } from './menuWineParse'
import type { ScorePrediction } from './predictScore'
import { compositeScore } from './ranking'
import { formatScoreAverage, formatScoreOutOf } from './scoreScale'

/** How a scan result reads (#1017). Words only: nothing here changes a score, a match or the order. */

/** The longest label a "Save to try" button can show. Both buttons make room for it, so a tap never moves anything. */
export const SAVED_LABEL = 'Saved to try'

/** The wine as one line, without a winery the name already says. */
export function menuName(m: Pick<MenuMatch, 'line' | 'winery' | 'wineName' | 'vintage'>): string {
  const { line, winery, wineName, vintage = '' } = m
  if (!winery || !wineName || !containsPhrase(wineName, winery)) return line
  return formatMenuWineLine(vintage, '', wineName)
}

/** A price on two lines only when the menu says what each half is: "$18 glass / $72 bottle". "$17 / $68" doesn't, so it stays as printed. */
export function priceLines(price: string): string[] {
  const parts = price.split('/').map((part) => part.trim())
  const named = (part: string) => /\d/.test(part) && /\p{L}{2,}/u.test(part.replace(/\b(?:EUR|USD|GBP|CHF)\b/gi, ''))
  return parts.length > 1 && parts.every(named) ? parts : [price]
}

/** How many wines a type's average rests on. Null when these wines no longer give it: one was added or changed since the scan. */
function typeCount(type: string, average: string, tried: readonly Wine[], preference: RankingPreference): number | null {
  const scores = tried
    .filter((wine) => wine.type.toLowerCase() === type.toLowerCase())
    .map((wine) => compositeScore(wine, preference))
    .filter((score) => score > 0)
  if (scores.length === 0) return null
  return formatScoreAverage(scores.reduce((sum, score) => sum + score, 0) / scores.length) === average ? scores.length : null
}

/** A reason in fewer words, saying how many wines it rests on. One it doesn't know stays as it is. */
export function rowReason(reason: string, tried: readonly Wine[], preference: RankingPreference): string {
  const rated = reason.match(/^In your cellar — you rated (it|the \d{4}) (.+)$/)
  if (rated) return `You rated ${rated[1]} ${rated[2]}`
  const unrated = reason.match(/^In your cellar — (?:the (\d{4}), )?not rated yet$/)
  if (unrated) return unrated[1] ? `The ${unrated[1]} is in your cellar, not rated yet` : 'In your cellar, not rated yet'
  const grape = reason.match(/^You average (\S+) across (\d+) (.+) wines$/)
  if (grape) return `Your ${grape[2]} ${grape[3]}s average ${grape[1]}`
  const type = reason.match(/^You average (\S+) on (\S+) wines$/)
  if (type) {
    const [, average, name] = type
    const count = typeCount(name!, average!, tried, preference)
    const kind = name!.toLowerCase()
    if (count === 1) return `Your one ${kind} wine scored ${average}`
    return `Your ${count ? `${count} ` : ''}${kind} wines average ${average}`
  }
  return reason.replace(/ — an adventure$/, '')
}

const NOT_RATED = /^In your cellar — (?:the \d{4}, )?not rated yet$/

/** The reason the match rests on goes first: "nothing to go on" and "not rated yet" say less than any other. */
export function strongestFirst(reasons: readonly string[], standIn?: string): string[] {
  const weak = (reason: string) => Number(reason === standIn || NOT_RATED.test(reason))
  return [...reasons].sort((a, b) => weak(a) - weak(b))
}

const RATED_ONE = /^You rated a (.+) (\d+(?:\.\d+)?\/10)$/
const LOVED = /^You loved (.+) from (.+)$/

/** "You rated a Nebbiolo 9.5/10" and "You loved Barolo Riserva from Piedmont" say so when they are one bottle, instead of sounding like two. */
export function reasonsOnce(reasons: readonly string[], tried: readonly Wine[], preference: RankingPreference): string[] {
  const [first, second, ...rest] = reasons
  const one = first?.match(RATED_ONE)
  const loved = second?.match(LOVED)
  if (!one || !loved) return [...reasons]
  const [, grape, score] = one
  const [, name, place] = loved
  const same = tried.some(
    (wine) =>
      wine.name === name &&
      containsPhrase(`${wine.varietal} ${wine.name}`, grape!.toLowerCase()) &&
      formatScoreOutOf(compositeScore(wine, preference)) === score,
  )
  return same ? [first!, `The ${grape} you rated was ${name}, from ${place}`, ...rest] : [...reasons]
}

/**
 * What a likely score rests on. Every guess also leans on the person's average,
 * so it says so, and it doesn't name again the wines that `above`, the sentence
 * right over it, has just named.
 */
export function likelyBasis({ basis, fromQuiz }: ScorePrediction, above?: string): string {
  if (fromQuiz || basis.startsWith('your average across ')) return `Based on ${basis}`
  const one = basis.match(/^the (.+) you rated$/)
  const single = basis.match(/^your 1 (.+)$/)
  const said =
    above !== undefined &&
    (one
      ? above.match(RATED_ONE)?.[1] === one[1]
      : above.toLowerCase().startsWith(single ? `your one ${single[1]!.toLowerCase()} scored ` : `${basis.toLowerCase()} average `))
  return `Based on ${said ? 'that' : basis} and your overall average`
}

/** What a match compares a wine with, and how many ratings that is. Null with nothing to compare. */
export function matchNote(rated: number, quiz: boolean): string | null {
  const wines = rated === 0 ? '' : rated === 1 ? 'the 1 wine you’ve rated' : `the ${rated} wines you’ve rated`
  const by = [wines, quiz ? 'your taste quiz' : ''].filter(Boolean).join(' and ')
  return by ? `Match is how well a wine fits ${by}.` : null
}

/** What stands in for a top pick when wines share the best match. Null when one wine is first. */
export function tieNote(matches: readonly Pick<MenuMatch, 'score' | 'fallback'>[]): string | null {
  const best = matches[0]
  if (!best || best.fallback) return null
  const tied = matches.filter((m) => !m.fallback && m.score === best.score).length
  if (tied < 2) return null
  return tied === matches.length ? 'These all tie.' : `The first ${tied} tie.`
}
