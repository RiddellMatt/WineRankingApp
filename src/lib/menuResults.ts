import { matchParsedMenuWines, mergeMenuMatches, rankedSince, type MenuMatch, type ParsedMenuWine } from '../menuMatch'
import type { RankingPreference, Wine } from '../types'
import type { TastePrior } from './tasteQuiz'
import type { CellarSource } from './useAccountCellar'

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
  /** Where the cellar they were scored by came from. */
  cellar: CellarSource
}

const COMPLETE: Record<CellarSource, number> = { none: 0, 'copy-loading': 1, copy: 1, account: 2 }

/**
 * The cellar finished loading after this list was scored (#569). A copy shown
 * while the account is still asked isn't the end of a load. A cellar the account
 * has given once is never late again, so a later reload can't move the list.
 */
function cellarCameLate(list: MenuResults, now: CellarSource): boolean {
  return now !== 'copy-loading' && COMPLETE[now] > COMPLETE[list.cellar]
}

function scoredAgain(list: MenuResults, basis: ScoreBasis): MenuResults {
  const { wines, rankingPreference, tastePrior } = basis
  const matches = list.photos.reduce<MenuMatch[]>(
    (all, read) => mergeMenuMatches(all, matchParsedMenuWines(read, wines, rankingPreference, tastePrior)),
    [],
  )
  return { matches, photos: list.photos, cellar: basis.cellar }
}

/** The results with one more photo. `previous` is the shelf being added to, or null for a new scan. */
export function withPhoto(previous: MenuResults | null, read: ParsedMenuWine[], basis: ScoreBasis): MenuResults {
  const before = previous && cellarCameLate(previous, basis.cellar) ? scoredAgain(previous, basis) : previous
  const found = matchParsedMenuWines(read, basis.wines, basis.rankingPreference, basis.tastePrior)
  return {
    matches: mergeMenuMatches(before?.matches ?? [], found),
    photos: [...(before?.photos ?? []), read],
    cellar: before?.cellar ?? basis.cellar,
  }
}

/**
 * The same results scored again, when the cellar came after them, or when they
 * were unranked and there is something to go on now. Null when they stay as they
 * are: the person's own edits never move a ranked list.
 */
export function caughtUp(list: MenuResults, basis: ScoreBasis): MenuResults | null {
  if (cellarCameLate(list, basis.cellar)) return scoredAgain(list, basis)
  const matches = rankedSince(list.matches, basis.wines, basis.rankingPreference, basis.tastePrior)
  return matches && { matches, photos: list.photos, cellar: basis.cellar }
}

/** A key per card that stays with the wine when the list is scored again, so its open sliders and "Saved" do too. */
export function cardKeys(list: MenuResults): string[] {
  const position = new Map(list.photos.flat().map((wine, i) => [wine, i]))
  return list.matches.map((m) => `${m.line}|${m.price ?? ''}|${position.get(m.scanned)}`)
}
