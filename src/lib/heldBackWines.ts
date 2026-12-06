import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'

/**
 * Device wines a free account could not take yet. Kept on the device, per
 * account, so they survive the web checkout redirect and upload once the
 * person goes Pro.
 */
export function heldBackWinesKey(userId: string): string {
  return `${STORAGE_PREFIX}.held-back-wines.v1.${userId}`
}

export function loadHeldBackWines(userId: string): Wine[] | null {
  try {
    const raw = localStorage.getItem(heldBackWinesKey(userId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return null
    return parsed as Wine[]
  } catch {
    return null
  }
}

export function saveHeldBackWines(userId: string, wines: Wine[] | null): void {
  try {
    if (wines && wines.length > 0) {
      localStorage.setItem(heldBackWinesKey(userId), JSON.stringify(wines))
    } else {
      localStorage.removeItem(heldBackWinesKey(userId))
    }
  } catch {
    // Private mode or a full quota. The person can still add them by hand.
  }
}
