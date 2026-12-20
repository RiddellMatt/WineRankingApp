import type { RankingPreference, Wine } from '../types'
import { STORAGE_PREFIX } from '../brand'
import { normalizeTriedOn, normalizeWinePhotos } from './wineMoments'
import { snapScore, toTenPoint } from './scoreScale'
import { normalizePours } from './winePours'
import { resolveWinePrices } from './winePrice'
import { mergeComparedWithIds } from './wineComparisons'

export const RANKING_PREFERENCE_OPTIONS: {
  value: RankingPreference
  title: string
  description: string
}[] = [
  {
    value: 'taste_first',
    title: 'Great taste',
    description: 'Enjoyment counts most.',
  },
  {
    value: 'balanced',
    title: 'Both equally',
    description: 'Enjoyment and value weigh the same.',
  },
  {
    value: 'value_first',
    title: 'Great value',
    description: 'Value counts most.',
  },
]

const LOCAL_PREF_KEY = `${STORAGE_PREFIX}.ranking-preference`
const SETUP_DONE_KEY = `${STORAGE_PREFIX}.ranking-preference-setup-done`

export function getScoreWeights(pref: RankingPreference): { enjoyment: number; value: number } {
  switch (pref) {
    case 'taste_first':
      return { enjoyment: 0.6, value: 0.4 }
    case 'value_first':
      return { enjoyment: 0.4, value: 0.6 }
    default:
      return { enjoyment: 0.5, value: 0.5 }
  }
}

export function wineEnjoyment(wine: Partial<Wine>): number {
  return wine.ratingEnjoyment ?? wine.rating ?? 0
}

export function wineValueScore(wine: Partial<Wine>): number | null {
  const value = wine.ratingValue
  if (value != null && value > 0) return value
  return null
}

/** Composite rank from enjoyment + optional value, using profile weighting. */
export function compositeScore(
  wine: Partial<Wine>,
  pref: RankingPreference = 'balanced',
): number {
  const enjoyment = wineEnjoyment(wine)
  // A saved bottle can wait for a score. Zero enjoyment is unrated, not a 0.
  if (enjoyment <= 0) return 0
  const value = wineValueScore(wine)
  if (value == null) return snapScore(enjoyment)
  const weights = getScoreWeights(pref)
  return snapScore(enjoyment * weights.enjoyment + value * weights.value)
}

/** Higher score first. On a tie the more recent bottle leads, then the name. */
export function compareByRank(a: Wine, b: Wine, pref: RankingPreference): number {
  return (
    compositeScore(b, pref) - compositeScore(a, pref) ||
    (b.addedAt ?? 0) - (a.addedAt ?? 0) ||
    a.name.localeCompare(b.name)
  )
}

export function applyCompositeRating(wine: Wine, pref: RankingPreference): Wine {
  return { ...wine, rating: compositeScore(wine, pref) }
}

export function loadLocalRankingPreference(): RankingPreference | null {
  try {
    const raw = localStorage.getItem(LOCAL_PREF_KEY)
    if (raw === 'taste_first' || raw === 'balanced' || raw === 'value_first') return raw
  } catch {
    // ignore
  }
  return null
}

export function saveLocalRankingPreference(pref: RankingPreference): void {
  localStorage.setItem(LOCAL_PREF_KEY, pref)
  localStorage.setItem(SETUP_DONE_KEY, '1')
}

export function hasCompletedRankingPreferenceSetup(): boolean {
  if (localStorage.getItem(SETUP_DONE_KEY) === '1') return true
  return loadLocalRankingPreference() != null
}

export function resolveRankingPreference(
  profilePref?: RankingPreference | null,
): RankingPreference {
  return profilePref ?? loadLocalRankingPreference() ?? 'balanced'
}

export function needsRankingPreferenceSetup(
  profilePref: RankingPreference | null | undefined,
  options?: { profilePending?: boolean },
): boolean {
  if (options?.profilePending) return false
  if (profilePref) return false
  if (hasCompletedRankingPreferenceSetup()) return false
  return true
}

/**
 * "Not now" on the ranking question saves no preference. It only snoozes the
 * question on this device, per account, for a week (board decision on #376):
 * it comes back at most once every 7 days until answered.
 */
export const RANKING_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

export const RANKING_PROMPT_SNOOZE_PREFIX = `${STORAGE_PREFIX}.ranking-prompt-snoozed.`

/** Who a snooze or a session skip belongs to: the signed-in account, or the guest. */
export function rankingPromptAccount(userId: string | null | undefined): string {
  return userId ?? 'guest'
}

export function rankingPromptSnoozeKey(userId: string | null | undefined): string {
  return `${RANKING_PROMPT_SNOOZE_PREFIX}${rankingPromptAccount(userId)}`
}

/**
 * A "Not now" hides the question for the rest of the session only for the
 * account that chose it: signing out and in as someone else (no reload) asks again.
 */
export function rankingPromptSkippedFor(skippedBy: string | null, userId: string | null | undefined): boolean {
  return skippedBy != null && skippedBy === rankingPromptAccount(userId)
}

/** When this account last chose "Not now" on this device, or null. */
export function rankingPromptSnoozedAt(userId: string | null | undefined): number | null {
  try {
    const raw = localStorage.getItem(rankingPromptSnoozeKey(userId))
    if (raw == null) return null
    const at = Number(raw)
    return Number.isFinite(at) ? at : null
  } catch {
    return null
  }
}

export function snoozeRankingPrompt(userId: string | null | undefined, now = Date.now()): void {
  try {
    localStorage.setItem(rankingPromptSnoozeKey(userId), String(now))
  } catch {
    // Private mode or blocked storage: the session flag still hides it.
  }
}

/** Snoozed for a week after "Not now". A clock moved far back or ahead ends the snooze. */
export function isRankingPromptSnoozed(userId: string | null | undefined, now = Date.now()): boolean {
  const at = rankingPromptSnoozedAt(userId)
  if (at == null) return false
  return Math.abs(now - at) < RANKING_PROMPT_SNOOZE_MS
}

/** Whether the "Personalize your rankings" dialog should be on screen now. */
export function rankingPromptShouldOpen(input: {
  due: boolean
  otherSheetOpen: boolean
  profilePref: RankingPreference | null | undefined
  profilePending: boolean
  skippedThisSession: boolean
  userId: string | null | undefined
  now?: number
}): boolean {
  if (!input.due || input.otherSheetOpen || input.skippedThisSession) return false
  if (!needsRankingPreferenceSetup(input.profilePref, { profilePending: input.profilePending })) return false
  return !isRankingPromptSnoozed(input.userId, input.now)
}

/** Backfill legacy exports and old saves that only had `rating`. */
export function normalizeWine(raw: Partial<Wine>): Wine {
  const scale = raw.ratingScale === 10 ? 10 : 5
  const enjoyment = toTenPoint(raw.ratingEnjoyment ?? raw.rating ?? 0, scale)
  const pref = loadLocalRankingPreference() ?? 'balanced'
  const wine: Wine = {
    id: raw.id ?? crypto.randomUUID(),
    name: raw.name ?? '',
    winery: raw.winery ?? '',
    vintage: raw.vintage ?? null,
    type: raw.type ?? 'Red',
    varietal: raw.varietal ?? '',
    region: raw.region ?? '',
    ...resolveWinePrices(raw),
    ratingEnjoyment: enjoyment,
    ratingValue:
      raw.ratingValue != null && raw.ratingValue > 0 ? toTenPoint(raw.ratingValue, scale) : null,
    ratingScale: 10,
    ratingBuyAgain: raw.ratingBuyAgain ?? null,
    rating: raw.rating ?? enjoyment,
    notes: raw.notes ?? '',
    tastingTags: Array.isArray(raw.tastingTags) ? raw.tastingTags : [],
    withFriendIds: Array.isArray(raw.withFriendIds) ? raw.withFriendIds : [],
    comparedWithIds: mergeComparedWithIds(raw.comparedWithIds, [], raw.id),
    purchasedAt: raw.purchasedAt ?? '',
    triedOn: normalizeTriedOn(raw.triedOn),
    pours: normalizePours(raw.pours),
    photos: normalizeWinePhotos(raw.photos),
    taste: raw.taste ?? {},
    tasteSource: raw.tasteSource,
    status: raw.status === 'wishlist' ? 'wishlist' : 'tried',
    addedAt: raw.addedAt ?? Date.now(),
  }
  return applyCompositeRating(wine, pref)
}

/** Favorites reuse `ratingBuyAgain` (5 = favorited). */
export function isWineFavorite(wine: { ratingBuyAgain?: number | null }): boolean {
  return (wine.ratingBuyAgain ?? 0) >= 4.5
}

export function favoriteRatingValue(favorited: boolean): number | null {
  return favorited ? 5 : null
}
