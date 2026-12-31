import { triedAt } from './passportAtlas'
import { wineOriginCountry } from './wineGeo'
import { triedWines } from './wishlist'
import type { Wine } from '../types'

/** The last tried first, by the date each shows. */
export const newestTried = (a: Wine, b: Wine) => triedAt(b) - triedAt(a) || b.addedAt - a.addedAt

/** The wines behind a country's stamp. */
export function winesForCountry(country: string, wines: Wine[]): Wine[] {
  return triedWines(wines)
    .filter((wine) => wineOriginCountry(wine) === country)
    .sort(newestTried)
}
