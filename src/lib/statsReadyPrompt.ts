import { STORAGE_PREFIX } from '../brand'
import { STATS_TEASER_MIN_RATED } from './statsTeaser'

const DISMISSED_KEY = `${STORAGE_PREFIX}.stats-ready-dismissed`

function key(userId: string | null | undefined): string {
  return `${DISMISSED_KEY}.${userId ?? 'local'}`
}

/**
 * The cellar card that says a free account's taste profile is ready, from the
 * rated wine that fills in Stats. Shown once: either button retires it.
 */
export function statsReadyPromptDue(input: {
  pro: boolean
  ratedCount: number
  userId: string | null | undefined
}): boolean {
  if (input.pro || input.ratedCount < STATS_TEASER_MIN_RATED) return false
  try {
    return localStorage.getItem(key(input.userId)) !== '1'
  } catch {
    return false
  }
}

export function dismissStatsReadyPrompt(userId: string | null | undefined): void {
  try {
    localStorage.setItem(key(userId), '1')
  } catch {
    // The card can come back next launch.
  }
}
