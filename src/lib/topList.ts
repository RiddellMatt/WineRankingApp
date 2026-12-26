import { APP_NAME, SITE_URL } from '../brand'
import { NEUTRAL_NAME } from './displayName'
import { compositeScore } from './ranking'
import { formatScoreOutOf } from './scoreScale'
import type { RankingPreference, Wine } from '../types'

/**
 * Share your top 10 (DEVELOPMENT_PLAN #34): what goes into the list. Only
 * names, wineries, vintages, types and scores; never notes, places, photos or
 * friends. Sending it is in topListShare.ts.
 */
export const TOP_LIST_SIZE = 10
export const TOP_LIST_MIN = 3

export interface TopListEntry {
  name: string
  winery: string
  vintage: string
  type: string
  score: string
}

/** The best-ranked tried wines, in cellar order. */
export function topListEntries(wines: Wine[], pref: RankingPreference): TopListEntry[] {
  return wines
    .filter((w) => w.status !== 'wishlist')
    .map((w) => ({ w, score: compositeScore(w, pref) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_LIST_SIZE)
    .map(({ w, score }) => ({
      name: w.name.trim().slice(0, 120),
      winery: (w.winery ?? '').trim().slice(0, 120),
      vintage: w.vintage != null ? String(w.vintage) : '',
      type: w.type,
      score: formatScoreOutOf(score),
    }))
}

export function topListTitle(displayName: string | null | undefined, count: number): string {
  const chosen = displayName?.trim()
  const name = chosen === NEUTRAL_NAME ? '' : chosen?.split(/\s+/)[0]?.slice(0, 40)
  const top = count >= TOP_LIST_SIZE ? 'top 10' : `top ${count}`
  return name ? `${name}’s ${top} wines` : `My ${top} wines`
}

/** Plain text, for when there's no link (signed out, or offline). */
export function topListText(title: string, entries: TopListEntry[]): string {
  const lines = entries.map((e, i) => `${i + 1}. ${e.name}${e.winery ? `, ${e.winery}` : ''} (${e.score})`)
  return `${title}\n${lines.join('\n')}\n\nRanked on ${APP_NAME}: ${SITE_URL}`
}

export function topListFunctionUrl(projectUrl: string, id: string): string {
  return `${projectUrl.replace(/\/$/, '')}/functions/v1/top-list?id=${encodeURIComponent(id)}`
}
