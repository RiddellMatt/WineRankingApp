import { wineEnjoyment } from './ranking'
import { SCORE_MAX, SCORE_STEP, formatScore, snapScore } from './scoreScale'
import { formatTriedOn, normalizeTriedOn } from './wineMoments'
import { tastingMoments, type Pour } from './winePours'
import type { WineStatus } from '../types'

export type NightPick = 'this' | 'other' | 'same'

export interface SameNightSource {
  id: string
  name: string
  vintage?: number | null
  status?: WineStatus
  triedOn?: string | null
  pours?: Pour[]
  purchasedAt?: string
  ratingEnjoyment?: number | null
  rating?: number
  addedAt?: number
}

export interface SameNightCompanion {
  id: string
  name: string
  enjoyment: number
  place: string
}

function placeKey(value: string | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function nightDates(wine: SameNightSource): string[] {
  const dates = new Set<string>()
  for (const moment of tastingMoments(wine)) {
    const day = normalizeTriedOn(moment.triedOn)
    if (day) dates.add(day)
  }
  return [...dates]
}

function companionName(wine: SameNightSource, group: readonly SameNightSource[]): string {
  const name = wine.name.trim() || 'Another bottle'
  const sameName = group.filter((other) => other.name.trim().toLowerCase() === name.toLowerCase())
  if (sameName.length > 1 && wine.vintage) return `${name} ${wine.vintage}`
  return name
}

/**
 * Other rated bottles from the same calendar day and the same place.
 * A blank place only matches another blank place, so two restaurants on
 * one date stay separate.
 */
export function sameNightCompanions(
  cellar: readonly SameNightSource[],
  current: { id?: string; triedOn: string | null; purchasedAt: string },
): SameNightCompanion[] {
  const night = normalizeTriedOn(current.triedOn)
  if (!night) return []
  const place = placeKey(current.purchasedAt)
  const matches = cellar.filter((wine) => {
    if (wine.id === current.id) return false
    if (wine.status === 'wishlist') return false
    if (placeKey(wine.purchasedAt) !== place) return false
    if (!nightDates(wine).includes(night)) return false
    return wineEnjoyment({ ratingEnjoyment: wine.ratingEnjoyment ?? undefined, rating: wine.rating }) > 0
  })
  matches.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || a.name.localeCompare(b.name))
  return matches.map((wine) => ({
    id: wine.id,
    name: companionName(wine, matches),
    enjoyment: wineEnjoyment({
      ratingEnjoyment: wine.ratingEnjoyment ?? undefined,
      rating: wine.rating,
    }),
    place: (wine.purchasedAt ?? '').trim().replace(/\s+/g, ' '),
  }))
}

/**
 * Place this bottle beside one from the same night.
 * A score already on the right side of the other bottle stays put.
 * Unrated is 0, so a "worse" answer never lands on 0.
 */
export function enjoymentAfterNightPick(
  current: number,
  other: number,
  pick: NightPick,
): number {
  const otherScore = snapScore(other)
  if (!(otherScore > 0)) return snapScore(current)
  if (pick === 'same') return otherScore
  const currentScore = snapScore(current)
  if (pick === 'this') {
    if (currentScore > otherScore) return currentScore
    return snapScore(Math.min(SCORE_MAX, otherScore + SCORE_STEP))
  }
  if (currentScore > 0 && currentScore < otherScore) return currentScore
  const below = snapScore(otherScore - SCORE_STEP)
  return below > 0 ? below : SCORE_STEP
}

export function sameNightHeading(night: string, place: string, today: string): string {
  const when = night === today ? 'Tonight' : formatTriedOn(night)
  const where = place.trim().replace(/\s+/g, ' ')
  return where ? `${when} at ${where}` : when
}

export function sameNightNote(options: {
  previous: number
  next: number
  otherName: string
  pick: NightPick
  tonight: boolean
}): string {
  const nextLabel = formatScore(options.next)
  const relation =
    options.pick === 'this' ? 'just above' : options.pick === 'other' ? 'just below' : 'the same as'
  const whose = options.tonight ? "tonight's" : "that night's"
  const tail = `${relation} ${whose} ${options.otherName}`
  const previous = snapScore(options.previous)
  const next = snapScore(options.next)
  if (!(previous > 0)) return `Set to ${nextLabel}, ${tail}.`
  if (previous === next) return `Kept at ${nextLabel}, ${tail}.`
  return `Moved from ${formatScore(previous)} to ${nextLabel}, ${tail}.`
}

export function thisBottleChoice(name: string): string {
  const label = name.trim()
  return label ? `This ${label}` : 'This bottle'
}

/** A new tasted bottle is dated today. An edit keeps a blank date blank. */
export function openingTriedOn(options: {
  stored: string | null | undefined
  wishlist: boolean
  editingExistingTried: boolean
  today: string
}): string | null {
  if (options.wishlist) return null
  const stored = normalizeTriedOn(options.stored)
  if (stored) return stored
  if (options.editingExistingTried) return null
  return normalizeTriedOn(options.today)
}
