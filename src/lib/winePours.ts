import type { Wine } from '../types'
import { normalizeTriedOn } from './wineMoments'
import { isGrapeOrRegionOnly, producerMissing } from './wineWords'

/** One more time this bottle was opened, after the original tasting. */
export interface Pour {
  triedOn: string | null
  /** Names the one "Had it again" logged, so its Undo takes that one and no other (#1015). */
  id?: string
}

const MAX_POURS = 50

export function normalizePours(value: unknown): Pour[] {
  if (!Array.isArray(value)) return []
  const pours: Pour[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as { triedOn?: unknown; tried_on?: unknown; id?: unknown }
    pours.push({ triedOn: normalizeTriedOn(raw.triedOn ?? raw.tried_on), ...(typeof raw.id === 'string' && { id: raw.id }) })
    if (pours.length >= MAX_POURS) break
  }
  return pours
}

/** Tried wines count the first tasting plus every later pour. */
export function timesTried(wine: Pick<Wine, 'status' | 'pours'>): number {
  if (wine.status === 'wishlist') return 0
  return 1 + (wine.pours?.length ?? 0)
}

/** First tasting, then each later pour, oldest first. */
export function tastingMoments(wine: Pick<Wine, 'status' | 'triedOn' | 'pours'>): Pour[] {
  if (wine.status === 'wishlist') return []
  return [{ triedOn: normalizeTriedOn(wine.triedOn) }, ...normalizePours(wine.pours)]
}

/** The days of these pours, to compare by. */
export function pourDays(pours: unknown): (string | null)[] {
  return normalizePours(pours).map((pour) => pour.triedOn)
}

/**
 * These pours, each as it was given, without the one "Had it again" logged as
 * `id` (#1015). All of them when they are the days from before that tap: it isn't
 * among them. Null when it can't be told which one it was: something rewrote the
 * dates without the id, and no date is taken off.
 */
export function withoutPour<T>(pours: readonly T[], id: string, before: (string | null)[]): T[] | null {
  const rest = pours.filter((pour) => (pour as { id?: unknown } | null)?.id !== id)
  if (rest.length < pours.length) return rest
  return JSON.stringify(pourDays(pours)) === JSON.stringify(before) ? rest : null
}

/** A name as it is compared: no case, accents or punctuation. */
export function identityText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Same bottle already in the tried cellar.
 * The name has to match. Winery and vintage only rule a wine out when both
 * sides filled them in and they disagree, so a scan that missed the producer
 * still finds the bottle, unless the name is only a grape or a place
 * ("Cabernet Sauvignon"), which any producer could have made.
 */
export function findCellarDuplicate(
  wines: readonly Wine[],
  candidate: Pick<Wine, 'id' | 'name' | 'winery' | 'vintage' | 'status'>,
): Wine | undefined {
  if (candidate.status === 'wishlist') return undefined
  const name = identityText(candidate.name)
  if (name.length < 2) return undefined
  const winery = identityText(candidate.winery ?? '')
  return wines.find((wine) => {
    if (wine.status === 'wishlist' || wine.id === candidate.id) return false
    if (identityText(wine.name) !== name) return false
    const otherWinery = identityText(wine.winery ?? '')
    if (winery && otherWinery && winery !== otherWinery) return false
    if (producerMissing(candidate, wine)) return false
    if (
      candidate.vintage != null &&
      wine.vintage != null &&
      candidate.vintage !== wine.vintage
    ) {
      return false
    }
    return true
  })
}

/** `findCellarDuplicate` for many wines in a row: only the cellar's wines of the same name are compared. */
export function cellarLookup(wines: readonly Wine[]): (candidate: Parameters<typeof findCellarDuplicate>[1]) => Wine | undefined {
  const byName = new Map<string, Wine[]>()
  for (const wine of wines) {
    const name = identityText(wine.name)
    const same = byName.get(name)
    if (same) same.push(wine)
    else byName.set(name, [wine])
  }
  return (candidate) => findCellarDuplicate(byName.get(identityText(candidate.name)) ?? [], candidate)
}

/**
 * Whether to say "In your cellar" about a wine. A grape or place with no
 * producer never is, even when the cellar has one saved under the same name.
 */
export function isInCellar(
  wines: readonly Wine[],
  candidate: Pick<Wine, 'name' | 'winery' | 'vintage'>,
): boolean {
  if (!candidate.winery?.trim() && isGrapeOrRegionOnly(candidate.name)) return false
  return Boolean(findCellarDuplicate(wines, { ...candidate, id: 'draft', status: 'tried' }))
}
