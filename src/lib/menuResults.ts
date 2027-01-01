import {
  cellarButton,
  isUnranked,
  matchParsedMenuWines,
  menuCard,
  mergeMenuMatches,
  rankedSince,
  rescoreMenuMatches,
  unrankedNotice,
  type MenuMatch,
  type ParsedMenuWine,
} from '../menuMatch'
import type { RankingPreference, Wine } from '../types'
import { predictScore, type ScorePrediction } from './predictScore'
import { compositeScore } from './ranking'
import type { TastePrior } from './tasteQuiz'
import type { CellarSource } from './useAccountCellar'
import { menuMatchToTriedDraft, menuScoreWords } from './wishlist'

/** What a list is scored by. */
export interface ScoreBasis {
  wines: Wine[]
  rankingPreference: RankingPreference
  tastePrior: TastePrior | null
  /** Where `wines` came from. */
  cellar: CellarSource
}

/** Scan results, with what it takes to score them again as a new scan would. */
export interface MenuResults {
  matches: MenuMatch[]
  /** The wines as they were read, a list per photo. Wines that tie are shown in this order. */
  photos: ParsedMenuWine[][]
  /** The cellar they were scored by, and where it came from. */
  wines: Wine[]
  cellar: CellarSource
  /** The taste quiz was one of the things that ranked them. */
  quiz: boolean
}

/** What this person's cards leave out: it changes what a new score would show. */
export interface CardLocks {
  pro: boolean
  detailsLocked: boolean
}

const COMPLETE: Record<CellarSource, number> = { none: 0, copy: 1, account: 2 }

/**
 * A fuller cellar than the one that scored this list is here (#569). A cellar
 * the account has given once is never late again, so the person's own edits and
 * later reloads don't count.
 */
function cellarCameLate(list: MenuResults, now: CellarSource): boolean {
  return COMPLETE[now] > COMPLETE[list.cellar]
}

function scoredAgain(list: MenuResults, basis: ScoreBasis): MenuResults {
  const { wines, rankingPreference, tastePrior, cellar } = basis
  const matches = list.photos.reduce<MenuMatch[]>(
    (all, read) => mergeMenuMatches(all, matchParsedMenuWines(read, wines, rankingPreference, tastePrior)),
    [],
  )
  return { matches, photos: list.photos, wines, cellar, quiz: tastePrior !== null }
}

/** The likely score on a result card. */
export function menuPrediction(
  m: MenuMatch,
  wines: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): ScorePrediction | null {
  if (m.unscored) return null
  const draft = menuMatchToTriedDraft(m)
  // Nothing to match it by: the guess is the add form's own, from what the form is given (#960).
  if (m.fallback) {
    const { name, winery, varietal, region, type } = draft
    // The form guesses from three letters of a name.
    if (name.trim().length < 3) return null
    return predictScore({ name, winery, varietal, region, type }, wines, rankingPreference, tastePrior)
  }
  const ratedBottle = m.cellarWine && compositeScore(m.cellarWine, rankingPreference) > 0 ? m.cellarWine : null
  const wine = { ...draft, ...menuScoreWords(m) }
  return predictScore(wine, wines, rankingPreference, tastePrior, ratedBottle)
}

/** Everything on the results that the cellar decides, as text, to tell whether a new score would show. */
function onScreen(matches: MenuMatch[], wines: Wine[], basis: ScoreBasis, { pro, detailsLocked }: CardLocks): string {
  const { rankingPreference, tastePrior } = basis
  const unranked = isUnranked(matches)
  return JSON.stringify([
    unrankedNotice(matches, wines, rankingPreference, tastePrior),
    // "Rate a few wines first"
    !unranked && wines.length === 0 && !tastePrior,
    matches.map((m, i) => {
      const card = menuCard(matches, i)
      const prediction = detailsLocked ? null : menuPrediction(m, wines, rankingPreference, tastePrior)
      return [
        m.line,
        m.price,
        unranked || card.unknown ? null : m.score,
        card.topPick,
        card.unknown,
        card.canShare && !detailsLocked,
        detailsLocked ? null : [card.reasons, cellarButton(m)],
        prediction && (!pro && !prediction.fromQuiz ? 'locked' : [prediction, m.cellarVintage]),
      ]
    }),
  ])
}

/**
 * The list the update button would give: what a scan made now would show. Null
 * when the cellar didn't come late, or nothing on screen would change.
 */
export function updateOffered(list: MenuResults, basis: ScoreBasis, locks: CardLocks): MenuResults | null {
  if (!cellarCameLate(list, basis.cellar)) return null
  const next = scoredAgain(list, basis)
  return onScreen(next.matches, next.wines, basis, locks) === onScreen(list.matches, list.wines, basis, locks) ? null : next
}

/** The results with one more photo. `previous` is the shelf being added to, or null for a new scan. */
export function withPhoto(previous: MenuResults | null, read: ParsedMenuWine[], basis: ScoreBasis): MenuResults {
  const before = previous && cellarCameLate(previous, basis.cellar) ? scoredAgain(previous, basis) : previous
  const found = matchParsedMenuWines(read, basis.wines, basis.rankingPreference, basis.tastePrior)
  return {
    matches: mergeMenuMatches(before?.matches ?? [], found),
    photos: [...(before?.photos ?? []), read],
    wines: basis.wines,
    cellar: before?.cellar ?? basis.cellar,
    quiz: (before?.quiz ?? false) || basis.tastePrior !== null,
  }
}

/**
 * What changes without being asked: an unranked list ranks once the person gives
 * it something to go on. A late cellar never moves a list; it is only noted when
 * scoring by it would show nothing new. Null when the results stay as they are.
 */
export function caughtUp(list: MenuResults, basis: ScoreBasis, locks: CardLocks): MenuResults | null {
  const late = cellarCameLate(list, basis.cellar)
  if (late && !updateOffered(list, basis, locks)) return scoredAgain(list, basis)
  // With a late cellar waiting on the button, the quiz ranks by the one already used.
  const by = late ? list : basis
  const matches = rankedSince(list.matches, by.wines, basis.rankingPreference, basis.tastePrior)
  return matches && { matches, photos: list.photos, wines: by.wines, cellar: by.cellar, quiz: basis.tastePrior !== null }
}

/**
 * The cards with what the cellar says now: a wine deleted since the scan is no
 * longer called theirs, and one they have added since is (#695). The order and
 * the percentages stay the scan's.
 */
export function cardsNow(
  matches: MenuMatch[],
  tried: Wine[],
  rankingPreference: RankingPreference,
  tastePrior: TastePrior | null,
): { match: MenuMatch; button: ReturnType<typeof cellarButton> }[] {
  const ids = new Set(tried.map((wine) => wine.id))
  const now = new Map(rescoreMenuMatches(matches, tried, rankingPreference, tastePrior).map((m) => [m.scanned, m]))
  return matches.map((m) => {
    const next = now.get(m.scanned)!
    let match = m
    if (m.cellarWine && !ids.has(m.cellarWine.id)) {
      const { cellarWine, cellarVintage, newVintage, standInReason } = next
      // A card that keeps its percentage has no use for the line that stands in for one.
      const reasons = m.fallback ? next.reasons : next.reasons.filter((reason) => reason !== standInReason)
      match = { ...m, cellarWine, cellarVintage, newVintage, standInReason, reasons }
    }
    const button = cellarButton(match)
    return { match, button: button.inCellar ? button : cellarButton(next) }
  })
}

/** A key per card that stays with the wine when the list is scored again, so its open sliders and "Saved" do too. */
export function cardKeys(list: MenuResults): string[] {
  const position = new Map(list.photos.flat().map((wine, i) => [wine, i]))
  return list.matches.map((m) => `${m.line}|${m.price ?? ''}|${position.get(m.scanned)}`)
}
