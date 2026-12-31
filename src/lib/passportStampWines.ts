import { wineOriginCountry } from './wineGeo'
import { triedWines } from './wishlist'
import type { Wine } from '../types'

/** The wines behind a country's stamp, the last added first. */
export function winesForCountry(country: string, wines: Wine[]): Wine[] {
  return triedWines(wines)
    .filter((wine) => wineOriginCountry(wine) === country)
    .sort((a, b) => b.addedAt - a.addedAt)
}
