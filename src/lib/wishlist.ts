import type { MenuMatch } from '../menuMatch'
import { priceAmounts } from './menuPrice'
import { normalizeMenuWineFields } from './menuWineParse'
import { asWineType, menuWineKind, mixesColours, type MenuWineKind } from './menuWineType'
import { VARIETALS } from '../scanner'
import { lookupTaste, type TasteLookup } from '../tasteData'
import { findPhrase } from '../textMatch'
import type { Wine, WineDraft, WineType } from '../types'
import { normalizeWine } from './ranking'

export function isWishlist(wine: Pick<Wine, 'status'>): boolean {
  return wine.status === 'wishlist'
}

export function triedWines(wines: Wine[]): Wine[] {
  return wines.filter((w) => !isWishlist(w))
}

function localDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * A tried wine that was saved to try first. Marking a saved wine as tried
 * keeps the day it was saved, so a tasting dated after that day means it came
 * off the list. A wine saved and tried on the same day doesn't count.
 */
export function triedFromWishlist(wine: Pick<Wine, 'status' | 'addedAt' | 'triedOn'>): boolean {
  if (isWishlist(wine) || !wine.triedOn || !wine.addedAt) return false
  return wine.triedOn.slice(0, 10) > localDay(wine.addedAt)
}

export function wishlistWines(wines: Wine[]): Wine[] {
  return wines.filter(isWishlist)
}

export function triedCount(wines: Wine[]): number {
  return triedWines(wines).length
}

export function wishlistCount(wines: Wine[]): number {
  return wishlistWines(wines).length
}

export function wishlistIdentityKey(
  wine: Pick<Wine, 'name' | 'winery' | 'vintage'>,
): string {
  return `${wine.name.trim().toLowerCase()}|${(wine.winery ?? '').trim().toLowerCase()}|${wine.vintage ?? ''}`
}

export function isWishlistDuplicate(
  wines: Wine[],
  candidate: Pick<Wine, 'name' | 'winery' | 'vintage'>,
): boolean {
  const key = wishlistIdentityKey(candidate)
  return wines.some((w) => isWishlist(w) && wishlistIdentityKey(w) === key)
}

/** Build a wishlist stub from a friend's logged wine. The note says it came from a friend, not which one. */
export function friendWineToWishlist(wine: Wine, friendName?: string): Wine {
  const notes = friendName ? "Saved from a friend's cellar" : ''
  return normalizeWine({
    name: wine.name,
    winery: wine.winery ?? '',
    vintage: wine.vintage,
    type: wine.type,
    varietal: wine.varietal ?? '',
    region: wine.region ?? '',
    price: wine.price,
    glassPrice: wine.glassPrice,
    bottlePrice: wine.bottlePrice,
    status: 'wishlist',
    ratingEnjoyment: 0,
    ratingValue: null,
    ratingBuyAgain: null,
    notes,
    addedAt: Date.now(),
  })
}

/** Prefill a new tried wine from a bottle a friend tagged you on. Ratings stay yours to enter. */
export function friendWineToTriedDraft(wine: Wine): Wine {
  const { taste } = lookupTaste(wine.varietal ?? '', `${wine.name} ${wine.winery ?? ''}`, wine.type)
  return normalizeWine({
    name: wine.name,
    winery: wine.winery ?? '',
    vintage: wine.vintage,
    type: wine.type,
    varietal: wine.varietal ?? '',
    region: wine.region ?? '',
    price: wine.price,
    glassPrice: wine.glassPrice,
    bottlePrice: wine.bottlePrice,
    status: 'tried',
    ratingEnjoyment: 0,
    ratingValue: null,
    ratingBuyAgain: null,
    taste,
    tasteSource: 'typical',
    notes: '',
    addedAt: Date.now(),
  })
}

/** One number to save. From a glass and bottle pair ("14 / 52") that's the largest, the bottle. */
export function parseMenuPrice(raw: string | null): number | null {
  const amounts = raw ? priceAmounts(raw) : []
  return amounts.length > 0 ? Math.max(...amounts) : null
}

function parseVintageToken(raw: string | undefined): number | null {
  if (!raw) return null
  const token = raw.trim().toUpperCase()
  if (!token || token === 'NV') return null
  const year = Number(token)
  return Number.isFinite(year) ? year : null
}

/** The shelf scan puts the type last in its description: "Malbec · Mendoza · Red". */
function shelfType(description: string | undefined): WineType | null {
  return description?.includes(' · ') ? asWineType(description.split(' · ').pop()) : null
}

/** A menu wine as read, before it has a score. */
type MenuWineLine = Pick<MenuMatch, 'scanned' | 'line' | 'wineName' | 'description' | 'unscored'>

/** Red, White and so on, or null when nothing on the menu says (#537). */
function menuMatchKind(match: MenuWineLine): MenuWineKind {
  const scan = match.scanned
  if (match.unscored || scan?.unsure) return { type: null, basis: '' }
  // A producer split off the name by `normalizeMenuWineFields` can be the wine, so only the scan's own counts as one.
  const producer = scan?.winery?.trim()
  // The scan's own words: `line` has lost its commas, which tell "Donnafugata, Marsala" from "Florio Marsala".
  const name = producer ? (match.wineName ?? '') : scan?.name || match.line
  return menuWineKind({
    name: [name, scan?.varietal, scan?.region].filter(Boolean).join(', '),
    producer,
    blurb: match.description,
    section: asWineType(scan?.type) ?? shelfType(match.description),
  })
}

function menuMatchFields(match: MenuMatch): {
  name: string
  winery: string
  vintage: number | null
  price: number | null
  type: WineType | null
} {
  // Splitting its name may be what failed, so it is saved as it was read.
  if (match.unscored) {
    return {
      name: match.wineName || match.line,
      winery: match.winery ?? '',
      vintage: parseVintageToken(match.vintage),
      price: parseMenuPrice(match.price),
      type: null,
    }
  }

  let winery = match.winery?.trim() ?? ''
  let wineName = match.wineName?.trim() ?? ''

  if (!wineName) {
    const vintageMatch = match.line.match(/^(NV|19[5-9]\d|20\d{2})\s+(.*)$/i)
    wineName = vintageMatch ? vintageMatch[2]!.trim() : match.line.trim()
  }

  const split = normalizeMenuWineFields(winery || undefined, wineName)
  winery = split.winery
  wineName = split.name

  const vintage =
    parseVintageToken(match.vintage) ??
    (() => {
      const fromLine = match.line.match(/^(NV|19[5-9]\d|20\d{2})\b/i)
      return fromLine ? parseVintageToken(fromLine[1]) : null
    })()

  return {
    name: wineName || match.line.trim(),
    winery,
    vintage,
    price: parseMenuPrice(match.price),
    type: menuMatchKind(match).type,
  }
}

/**
 * Typical profile for a menu line, used on the scan card and when logging it as
 * tried. Null when the type isn't known: any profile would be a guess at a colour.
 */
export function menuMatchTaste(match: MenuMatch): TasteLookup | null {
  const { type, basis } = menuMatchKind(match)
  return type && lookupTaste(basis, '', type)
}

/**
 * What a menu wine is scored on. The match percentage and the card's likely score
 * both read this, so they can't take one wine for two different types (#537).
 */
export function menuScoreWords(match: MenuWineLine): {
  varietal: string
  region: string
  extraText: string
  type: WineType | null
  basis?: string
  grapeType?: WineType | null
} {
  const { type, basis } = menuMatchKind(match)
  const varietal = match.scanned?.varietal ?? ''
  const extraText = `${match.line} ${match.description ?? ''}`
  const grape = findPhrase(`${varietal} ${extraText}`, VARIETALS)
  // The same order `menuWineKind` reads in: the blurb only when nothing else names a grape.
  const printed = `${match.scanned?.name || match.line}, ${varietal}`
  const mixed = !type && mixesColours(findPhrase(printed, VARIETALS) ? printed : (match.description ?? ''))
  return {
    varietal,
    region: match.scanned?.region ?? '',
    extraText,
    type,
    // A red Pinot Noir rating says nothing about a Champagne, and a Syrah-Viognier of unknown colour isn't a red.
    grapeType: type ?? (mixed ? null : undefined),
    // A Mourvèdre rosé doesn't taste like a red Mourvèdre, so a grape names the profile only for its own type.
    basis: type ? (grape?.[1] === type ? grape[0] : basis) : undefined,
  }
}

/** `normalizeWine` fills in Red for old saved wines. A menu wine's unknown type stays unknown. */
function menuDraft({ type, ...fields }: Partial<WineDraft>): WineDraft {
  return { ...normalizeWine({ ...fields, type: type ?? undefined }), type: type ?? null }
}

/** A draft with a type is a wine that can be saved. Without one, the save form asks. */
export function hasType(draft: WineDraft): draft is Wine {
  return draft.type != null
}

/** Build a wishlist stub from a menu scan result line. */
export function menuMatchToWishlist(match: MenuMatch): WineDraft {
  return menuDraft({
    ...menuMatchFields(match),
    status: 'wishlist',
    ratingEnjoyment: 0,
    notes: '',
    addedAt: Date.now(),
  })
}

/** Prefill a tried wine from a menu line. The drinker still adds their own score. */
export function menuMatchToTriedDraft(match: MenuMatch): WineDraft {
  return menuDraft({
    ...menuMatchFields(match),
    status: 'tried',
    ratingEnjoyment: 0,
    ratingValue: null,
    taste: menuMatchTaste(match)?.taste,
    tasteSource: 'typical',
    notes: '',
    addedAt: Date.now(),
  })
}

export function formatWishlistDate(addedAt: number): string {
  return new Date(addedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}
