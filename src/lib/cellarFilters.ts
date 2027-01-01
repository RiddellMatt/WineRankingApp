import type { Wine, WineType } from '../types'
import { isWineFavorite } from './ranking'
import { tastingTagLabel, wineMatchesTagFilter } from './tastingTags'
import { listedPrices } from './winePrice'

export interface PriceRange {
  min: number
  max: number
}

/** What narrows the cellar's list, besides search. */
export interface CellarFilters {
  favorites: boolean
  type: WineType | 'All'
  price: PriceRange | null
  tag: string | null
}

export const NO_CELLAR_FILTERS: CellarFilters = { favorites: false, type: 'All', price: null, tag: null }

export function priceBoundsFromWines(wines: Wine[]): PriceRange | null {
  const prices = wines.flatMap((wine) => listedPrices(wine))
  if (prices.length === 0) return null
  const min = Math.floor(Math.min(...prices))
  let max = Math.ceil(Math.max(...prices))
  if (min === max) max = min + 1
  return { min, max }
}

/** A price range that leaves some priced wines out; the full range filters nothing. */
export function isPriceFilterActive(filter: PriceRange | null, bounds: PriceRange | null): filter is PriceRange {
  if (!filter || !bounds) return false
  return filter.min > bounds.min || filter.max < bounds.max
}

/** What search matches: name, winery, grape, region, notes, where it was bought and tags. */
export function wineMatchesSearch(wine: Wine, search: string): boolean {
  const q = search.trim().toLowerCase()
  if (!q) return true
  const tagText = (wine.tastingTags ?? []).map(tastingTagLabel).join(' ')
  return [wine.name, wine.winery, wine.varietal, wine.region, wine.notes, wine.purchasedAt, tagText]
    .join(' ')
    .toLowerCase()
    .includes(q)
}

export function wineMatchesFilters(wine: Wine, filters: CellarFilters, bounds: PriceRange | null): boolean {
  const { favorites, type, price, tag } = filters
  if (type !== 'All' && wine.type !== type) return false
  if (favorites && !isWineFavorite(wine)) return false
  if (!wineMatchesTagFilter(wine, tag)) return false
  if (!isPriceFilterActive(price, bounds)) return true
  return listedPrices(wine).some((amount) => amount >= price.min && amount <= price.max)
}

export function countMatches(wines: readonly Wine[], search: string, filters: CellarFilters, bounds: PriceRange | null): number {
  return wines.filter((wine) => wineMatchesFilters(wine, filters, bounds) && wineMatchesSearch(wine, search)).length
}
