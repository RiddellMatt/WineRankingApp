import { wineEnjoyment } from './ranking'
import { SCORE_MAX, SCORE_STEP, formatScore, snapScore } from './scoreScale'
import { formatTriedOn, normalizeTriedOn } from './wineMoments'
import { tastingMoments, type Pour } from './winePours'
import type { WineStatus, WineType } from '../types'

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
  type?: WineType | null
}

export interface SameNightCompanion {
  id: string
  name: string
  enjoyment: number
  place: string
  /** 'night' is the same day and place. 'week' is another bottle within a week. */
  when: 'night' | 'week'
  /** The tasting day used for the comparison. */
  day: string
}

/** Further back than this, a side-by-side answer is a guess. */
export const COMPARE_WINDOW_DAYS = 7
/** At most this many week bottles, so the rating section stays short. */
export const MAX_WEEK_COMPANIONS = 3

function dayNumber(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number)
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000)
}

function daysBetween(a: string, b: string): number {
  return Math.abs(dayNumber(a) - dayNumber(b))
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
  return matches.map((wine) => toCompanion(wine, matches, 'night', night))
}

function isRated(wine: SameNightSource): boolean {
  return wineEnjoyment({ ratingEnjoyment: wine.ratingEnjoyment ?? undefined, rating: wine.rating }) > 0
}

function toCompanion(
  wine: SameNightSource,
  group: readonly SameNightSource[],
  when: SameNightCompanion['when'],
  day: string,
): SameNightCompanion {
  return {
    id: wine.id,
    name: companionName(wine, group),
    enjoyment: wineEnjoyment({
      ratingEnjoyment: wine.ratingEnjoyment ?? undefined,
      rating: wine.rating,
    }),
    place: (wine.purchasedAt ?? '').trim().replace(/\s+/g, ' '),
    when,
    day,
  }
}

/**
 * Rated bottles tasted within a week of this one, other than the same night
 * and place (sameNightCompanions covers those). Same wine type first, then the
 * closest day, then the newest. Capped at MAX_WEEK_COMPANIONS.
 */
export function sameWeekCompanions(
  cellar: readonly SameNightSource[],
  current: {
    id?: string
    triedOn: string | null
    purchasedAt: string
    type?: WineType | null
  },
): SameNightCompanion[] {
  const night = normalizeTriedOn(current.triedOn)
  if (!night) return []
  const place = placeKey(current.purchasedAt)
  const candidates: { wine: SameNightSource; day: string; gap: number }[] = []
  for (const wine of cellar) {
    if (wine.id === current.id) continue
    if (wine.status === 'wishlist') continue
    if (!isRated(wine)) continue
    const dates = nightDates(wine)
    if (dates.includes(night) && placeKey(wine.purchasedAt) === place) continue
    let best: { day: string; gap: number } | null = null
    for (const day of dates) {
      const gap = daysBetween(day, night)
      if (gap > COMPARE_WINDOW_DAYS) continue
      if (!best || gap < best.gap) best = { day, gap }
    }
    if (best) candidates.push({ wine, ...best })
  }
  const sameType = (wine: SameNightSource) =>
    current.type && wine.type === current.type ? 0 : 1
  candidates.sort(
    (a, b) =>
      sameType(a.wine) - sameType(b.wine) ||
      a.gap - b.gap ||
      (b.wine.addedAt ?? 0) - (a.wine.addedAt ?? 0) ||
      a.wine.name.localeCompare(b.wine.name),
  )
  const picked = candidates.slice(0, MAX_WEEK_COMPANIONS)
  const group = picked.map((item) => item.wine)
  return picked.map((item) => toCompanion(item.wine, group, 'week', item.day))
}

/** "today", "yesterday", "on Saturday" within the last week, otherwise "on Dec 5". */
export function companionDayLabel(day: string, today: string): string {
  const gap = dayNumber(today) - dayNumber(day)
  if (gap === 0) return 'today'
  if (gap === 1) return 'yesterday'
  const [year, month, date] = day.split('-').map(Number)
  const local = new Date(year, month - 1, date)
  if (gap > 1 && gap < 7) {
    return `on ${local.toLocaleDateString(undefined, { weekday: 'long' })}`
  }
  return `on ${local.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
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
  /** For a bottle from another day, e.g. "on Saturday". */
  otherDayLabel?: string
}): string {
  const nextLabel = formatScore(options.next)
  const relation =
    options.pick === 'this' ? 'just above' : options.pick === 'other' ? 'just below' : 'the same as'
  const whose = options.tonight ? "tonight's" : "that night's"
  const tail = options.otherDayLabel
    ? `${relation} the ${options.otherName} you had ${options.otherDayLabel}`
    : `${relation} ${whose} ${options.otherName}`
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
