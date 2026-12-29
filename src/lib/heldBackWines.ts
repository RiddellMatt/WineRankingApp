import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'
import type { ImportSource } from './wineImport'

/** Waits for Pro (#877). */
export type HeldWine = Wine & {
  /** Picked from a file. Without it, someone recorded this wine, or an app from before the mark held it. */
  fromFile?: true
  /** Picked with "Go Pro, import all", and from which kind of file, until it arrives. */
  importedFrom?: ImportSource
  /** Ids of the wines with this name that were brought in with it: it is none of them. */
  apartFrom?: string[]
}

/**
 * Device wines a free account could not take yet. Kept on the device, per
 * account, so they survive the web checkout redirect and upload once the
 * person goes Pro.
 */
export function heldBackWinesKey(userId: string): string {
  return `${STORAGE_PREFIX}.held-back-wines.v1.${userId}`
}

export function loadHeldBackWines(userId: string): HeldWine[] | null {
  try {
    const raw = localStorage.getItem(heldBackWinesKey(userId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return null
    return parsed as HeldWine[]
  } catch {
    return null
  }
}

/** False when the phone couldn't keep them (private mode or no room). What it held before then stays. */
export function saveHeldBackWines(userId: string, wines: HeldWine[] | null): boolean {
  try {
    if (wines && wines.length > 0) {
      localStorage.setItem(heldBackWinesKey(userId), JSON.stringify(wines))
    } else {
      localStorage.removeItem(heldBackWinesKey(userId))
    }
    return true
  } catch {
    return false
  }
}

/** The wine itself, as the account takes it. */
export function plainWine(held: HeldWine): Wine {
  const wine = { ...held }
  delete wine.fromFile
  delete wine.importedFrom
  delete wine.apartFrom
  return wine
}
