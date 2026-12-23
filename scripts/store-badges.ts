/**
 * The official App Store and Google Play badges on the website (#515).
 *
 * The badges belong to Apple and Google, and this repo is public, so the files
 * are never committed: they go in the git-ignored site/badges/, and
 * scripts/store-badges.json pins each one's hash. The website build puts a badge
 * on the pages only for a store whose switch is on in src/brand.ts, and stops if
 * that store's artwork isn't there or isn't the pinned file.
 *
 * Nothing is pinned yet: Matt accepts the badge terms first (docs/OWNER_TODO.md).
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BADGES_DIR = 'site/badges'

type Store = 'app-store' | 'play-store'

interface Badge {
  /** Its name in site/badges/ and on the site, under /badges/. */
  file: string
  alt: string
  /** The page that offers the official artwork. */
  from: string
  /** null until the licence is accepted and the official file is pinned. */
  sha256: string | null
  /** How much of the file's height the badge fills, when the artwork has clear space built in. */
  badgeShare: number
}

const BADGES: Record<Store, Badge> = JSON.parse(readFileSync(join(ROOT, 'scripts/store-badges.json'), 'utf8'))
const SWITCHES: Record<Store, string> = { 'app-store': 'APP_STORE_LIVE', 'play-store': 'PLAY_STORE_LIVE' }

export interface LiveBadge extends Badge {
  store: Store
  source: Buffer
}

/** The badges of the stores that are live. Throws, naming the file, if one isn't the pinned artwork. */
export function liveBadges(live: Record<Store, boolean>): LiveBadge[] {
  return (Object.keys(BADGES) as Store[]).filter((store) => live[store]).map((store) => {
    const badge = BADGES[store]
    const path = `${BADGES_DIR}/${badge.file}`
    const stop = (problem: string) =>
      new Error(`${SWITCHES[store]} is on in src/brand.ts, but the official badge ${path} ${problem}. The site must not go live without it. Artwork: ${badge.from}`)
    let source: Buffer
    try {
      source = readFileSync(join(ROOT, path))
    } catch {
      throw stop('is missing')
    }
    if (!badge.sha256) throw stop('has no sha256 in scripts/store-badges.json')
    const got = createHash('sha256').update(source).digest('hex')
    if (got !== badge.sha256) throw stop(`is not the pinned file (expected sha256 ${badge.sha256}, got ${got})`)
    return { ...badge, store, source }
  })
}

const APPLE_CREDIT = /Apple and iPhone are trademarks/
const LEGAL_END = /App Store is a service mark of Apple Inc\./

function swap(html: string, find: RegExp, replacement: string, what: string): string {
  if (!find.test(html)) throw new Error(`Store badges: ${what} not found on a page with store links`)
  return html.replace(find, replacement)
}

/** The page with each live badge in its store link, and the credits the badges need. */
export function withBadges(html: string, badges: LiveBadge[]): string {
  if (!html.includes('id="open-app-store"')) return html
  for (const { store, file, alt, badgeShare } of badges) {
    const image = `<img src="/badges/${file}" alt="${alt}"${badgeShare === 1 ? '' : ` style="--badge-share: ${badgeShare}"`} />`
    html = swap(html, new RegExp(`(<a class="store-badge" id="open-${store}"[^>]*>)[^<]*(</a>)`), `$1${image}$2`, `the ${store} link`)
    html = store === 'app-store'
      ? swap(html, APPLE_CREDIT, 'Apple, the Apple logo and iPhone are trademarks', "Apple's credit")
      : swap(html, LEGAL_END, '$& Google Play and the Google Play logo are trademarks of Google LLC.', 'the trademark line')
  }
  return html
}
