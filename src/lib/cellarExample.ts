import { STORAGE_PREFIX } from '../brand'

/** One finished ranked bottle, shown only while the tried list is empty. */
export const CELLAR_EXAMPLE = {
  rank: 1,
  name: 'Pinot Noir',
  winery: 'Sample Winery',
  score: 9,
} as const

export const CELLAR_EXAMPLE_CAPTION =
  "Wines you've tried show up here, ranked by how much you liked them."

function storageKey(userId: string | null): string {
  return `${STORAGE_PREFIX}.cellar-example.dismissed.${userId ?? 'guest'}`
}

export function cellarExampleVisible(triedCount: number, dismissed: boolean): boolean {
  return triedCount === 0 && !dismissed
}

export function hasDismissedCellarExample(userId: string | null): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) === '1'
  } catch {
    return false
  }
}

export function dismissCellarExample(userId: string | null): void {
  try {
    localStorage.setItem(storageKey(userId), '1')
  } catch {
    // Private mode or a blocked storage API. The example can return next launch.
  }
}
