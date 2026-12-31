import {
  countDrinkLocations,
  countOriginCombos,
  countOriginCountries,
  countRegions,
  type CountEntry,
} from './wineGeo'
import { friendDisplayLabel, type FriendProfile } from './friendsDb'
import { triedWines } from './wishlist'
import type { Wine } from '../types'

export interface PersonalPassport {
  totalTried: number
  countries: CountEntry[]
  originCombos: CountEntry[]
  regions: CountEntry[]
  drinkLocations: CountEntry[]
}

export interface FriendCellarSnapshot {
  id: string
  name: string
  avatarUrl?: string
  tried: Wine[]
}

export function buildPersonalPassport(wines: Wine[]): PersonalPassport {
  const tried = triedWines(wines)
  const countries = countOriginCountries(tried)
  const originCombos = countOriginCombos(tried)
  const regions = countRegions(tried)
  const drinkLocations = countDrinkLocations(tried)

  return {
    totalTried: tried.length,
    countries,
    originCombos,
    regions,
    drinkLocations,
  }
}

export function friendSnapshotFromWines(
  profile: FriendProfile,
  wines: Wine[],
  fallbackLabel = 'Friend',
): FriendCellarSnapshot {
  return {
    id: profile.id,
    name: friendDisplayLabel(profile, fallbackLabel),
    avatarUrl: profile.avatarUrl,
    tried: triedWines(wines),
  }
}
