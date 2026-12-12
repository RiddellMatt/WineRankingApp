import type { Wine } from '../types'
import { tastingDays } from './yearInWine'

/**
 * Weekly tasting rhythm, shown as a streak: how many weeks running you've used your cellar.
 *
 * A week counts when you log a tasting, pour a bottle again or save a wine to
 * try, so saving a bottle keeps it going without drinking anything. One missed
 * week is forgiven; two in a row end the rhythm. It earns no XP on purpose:
 * nothing here should reward drinking more.
 */

/** Weeks shown as dots on the profile, oldest first. */
export const RHYTHM_WEEKS_SHOWN = 8

export type RhythmWeek = 'active' | 'missed' | 'current'

export interface TastingRhythm {
  /** Active weeks in the current run. 0 when there's no run. */
  weeks: number
  activeThisWeek: boolean
  /** Last week was missed, so missing this one too ends the run. */
  atRisk: boolean
  /** The last few weeks, oldest first; the last is this week. */
  recent: RhythmWeek[]
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Local midnight on the Monday that starts the week of a date. */
function weekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const sinceMonday = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - sinceMonday)
  return d
}

/** Whole weeks between two Mondays, safe across daylight saving changes. */
function weeksBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / (7 * DAY_MS))
}

function parseDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** Weeks ago (0 = this week) of everything that counts toward the rhythm. */
function activeWeeksAgo(wines: readonly Wine[], now: Date): Set<number> {
  const thisWeek = weekStart(now)
  const ago = new Set<number>()
  const add = (date: Date | null) => {
    if (!date) return
    const n = weeksBetween(weekStart(date), thisWeek)
    if (n >= 0) ago.add(n)
  }
  for (const wine of wines) {
    if (wine.status === 'wishlist') {
      add(new Date(wine.addedAt))
      continue
    }
    for (const day of tastingDays(wine)) add(parseDay(day))
  }
  return ago
}

export function computeTastingRhythm(wines: readonly Wine[], now: Date = new Date()): TastingRhythm {
  const active = activeWeeksAgo(wines, now)
  const activeThisWeek = active.has(0)

  // This week only counts once it's active; until then it's still open.
  let weeks = activeThisWeek ? 1 : 0
  let missedInARow = 0
  const oldest = Math.max(...active, 0)
  for (let ago = 1; ago <= oldest; ago++) {
    if (active.has(ago)) {
      weeks += 1
      missedInARow = 0
    } else {
      missedInARow += 1
      if (missedInARow >= 2) break
    }
  }

  const recent: RhythmWeek[] = []
  for (let ago = RHYTHM_WEEKS_SHOWN - 1; ago >= 0; ago--) {
    recent.push(active.has(ago) ? 'active' : ago === 0 ? 'current' : 'missed')
  }

  return {
    weeks,
    activeThisWeek,
    atRisk: weeks > 0 && !activeThisWeek && !active.has(1),
    recent,
  }
}

/** The line next to the dots. */
export function rhythmLabel(rhythm: TastingRhythm): string {
  if (rhythm.weeks === 0) return 'Log or save a wine to start a weekly streak'
  const run = `${rhythm.weeks}-week streak`
  if (rhythm.atRisk) return `${run} · due this week`
  return run
}
