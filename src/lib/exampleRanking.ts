import { STORAGE_PREFIX } from '../brand'

export interface ExampleBottle {
  id: string
  name: string
  winery: string
  vintage: number
  score: number
  favorite: boolean
}

/** A finished ranking to look at. These rows are never saved as the person's wines. */
export const EXAMPLE_RANKING: ExampleBottle[] = [
  {
    id: 'example-ranking-les-hauts',
    name: 'Les Hauts',
    winery: 'Northline Example',
    vintage: 2019,
    score: 9.2,
    favorite: true,
  },
  {
    id: 'example-ranking-river-stones',
    name: 'River Stones',
    winery: 'Northline Example',
    vintage: 2021,
    score: 8.4,
    favorite: false,
  },
  {
    id: 'example-ranking-glass-house',
    name: 'Glass House',
    winery: 'Northline Example',
    vintage: 2020,
    score: 7.6,
    favorite: false,
  },
]

const DISMISS_PREFIX = `${STORAGE_PREFIX}.example-ranking.dismissed.v1.`

export function isExampleBottleId(id: string): boolean {
  return id.startsWith('example-ranking-')
}

/** Example rows never count toward the free cellar, even if one is passed in by mistake. */
export function winesCountingTowardFreeCap<T extends { id: string }>(wines: T[]): T[] {
  return wines.filter((wine) => !isExampleBottleId(wine.id))
}

function dismissKey(userId: string | null): string {
  return `${DISMISS_PREFIX}${userId ?? 'device'}`
}

export function exampleRankingDismissed(userId: string | null): boolean {
  try {
    return localStorage.getItem(dismissKey(userId)) === '1'
  } catch {
    return false
  }
}

export function dismissExampleRanking(userId: string | null): void {
  try {
    localStorage.setItem(dismissKey(userId), '1')
  } catch {
    // The list can still hide for this page view.
  }
}
