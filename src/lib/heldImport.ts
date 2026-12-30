import type { Wine } from '../types'
import { freeRoom, winesWithinFreeCellar } from './cellarLimits'
import type { HeldWine } from './heldBackWines'
import { importIdentity, type ImportSource } from './wineImport'
import { isGrapeOrRegionOnly } from './wineWords'

/**
 * Which wines wait on the phone for Pro (#877). One rule: a held wine
 * is only left out or replaced when it was picked from a file and the other one
 * is exactly the same: name, producer and vintage, and for a grape or region
 * with no producer the same tasting. A wine someone recorded always goes in, and
 * so does one held before there was a mark (`fromFile`). When in doubt, twice is better than lost.
 */
function wineKey(wine: Wine): string {
  const key = `${wine.status === 'wishlist' ? 'wishlist' : 'tried'}|${importIdentity(wine)}`
  if (wine.winery?.trim() || !isGrapeOrRegionOnly(wine.name, wine.region)) return key
  // "Cabernet Sauvignon" with no producer can be anyone's: only the same tasting is the same wine.
  return `${key}|${wine.triedOn ?? wine.ratingEnjoyment}`
}

/** What was said about the wine. The same for two rows means the file says nothing new. */
function tasting({ ratingEnjoyment, triedOn, notes, pours }: Wine): string {
  return JSON.stringify([ratingEnjoyment ?? null, triedOn || null, notes?.trim() ?? '', (pours ?? []).map((pour) => pour.triedOn || null)])
}

/**
 * Which held wine each picked one replaces, by index (#918). Only a clear pair counts, in this order: the same id;
 * the same wine and tasting; one held and one picked of that wine in all, as in a corrected file. The rest are new.
 */
function heldPlaces(held: readonly HeldWine[], picked: readonly HeldWine[]): Map<HeldWine, number> {
  const places = new Map<HeldWine, number>()
  const byId = new Map(held.map((wine, index) => [wine.id, index]))
  const picks = new Map<string, HeldWine[]>()
  for (const wine of picked) {
    const index = byId.get(wine.id)
    if (index !== undefined) places.set(wine, index)
    const key = wineKey(wine)
    picks.set(key, [...(picks.get(key) ?? []), wine])
  }
  const taken = new Set(places.values())
  const matches = new Map<string, number[]>()
  held.forEach((wine, index) => {
    if (wine.fromFile) matches.set(wineKey(wine), [...(matches.get(wineKey(wine)) ?? []), index])
  })
  for (const [key, same] of picks) {
    const all = matches.get(key) ?? []
    const open = all.filter((index) => !taken.has(index))
    const onlyTwo = all.length === 1 && same.length === 1
    for (const wine of same) {
      if (places.has(wine)) continue
      const at = open.findIndex((index) => onlyTwo || tasting(held[index]) === tasting(wine))
      if (at >= 0) places.set(wine, open.splice(at, 1)[0])
    }
  }
  return places
}

/**
 * Adds an import's wines to the ones already held. One that replaces a held wine (`heldPlaces`) keeps the held
 * id and takes what the file says now. Two wines of the same pick are never matched with each other.
 * `from` marks them as picked with "Go Pro, import all"; without it that mark
 * goes, because the import itself has reported them. `added`: the new ids.
 */
export function mergeHeld(held: readonly HeldWine[], picked: readonly HeldWine[], from?: ImportSource): { wines: HeldWine[]; added: string[] } {
  const wines = [...held]
  const places = heldPlaces(held, picked)
  const added: string[] = []
  for (const wine of picked) {
    const index = places.get(wine)
    if (index === undefined) {
      wines.push({ ...wine, fromFile: true, importedFrom: from })
      added.push(wine.id)
    } else {
      const apartFrom = [...(wines[index].apartFrom ?? []), ...(wine.apartFrom ?? [])]
      wines[index] = { ...wine, id: wines[index].id, fromFile: true, importedFrom: from, ...(apartFrom.length > 0 && { apartFrom }) }
    }
  }
  return { wines, added }
}

/** What a cellar's wine is recognised by. */
export type CellarWine = Pick<Wine, 'id' | 'name' | 'winery' | 'vintage' | 'region' | 'status' | 'triedOn' | 'ratingEnjoyment'>

/**
 * Held wines against the account's cellar.
 * `sent`: an upload that was cut short got them in, so they aren't sent over
 * what was changed since. `already`: picked from a file, and the cellar has
 * exactly that wine, not brought in with it.
 */
export function compareHeld(held: readonly HeldWine[], cellar: readonly CellarWine[]): { missing: HeldWine[]; sent: HeldWine[]; already: HeldWine[] } {
  const inCellar = new Set(cellar.map((wine) => wine.id))
  const heldIds = new Set(held.map((wine) => wine.id))
  const same = new Map<string, Wine[]>()
  for (const wine of cellar as readonly Wine[]) {
    if (heldIds.has(wine.id)) continue
    const key = wineKey(wine)
    same.set(key, [...(same.get(key) ?? []), wine])
  }
  const result = { missing: [] as HeldWine[], sent: [] as HeldWine[], already: [] as HeldWine[] }
  for (const wine of held) {
    if (inCellar.has(wine.id)) result.sent.push(wine)
    else if (wine.fromFile && same.get(wineKey(wine))?.some((other) => !wine.apartFrom?.includes(other.id))) result.already.push(wine)
    else result.missing.push(wine)
  }
  return result
}

/** Wines that wait, each with the ones of the same name that go in now: whatever is changed on those later, it is none of them. */
export function setApart(later: readonly HeldWine[], now: readonly Wine[]): HeldWine[] {
  const nameOf = ({ name }: Wine) => importIdentity({ name, winery: '', vintage: null })
  const byName = new Map<string, string[]>()
  for (const wine of now) byName.set(nameOf(wine), [...(byName.get(nameOf(wine)) ?? []), wine.id])
  return later.map((wine) => {
    const apartFrom = byName.get(nameOf(wine))
    return apartFrom ? { ...wine, apartFrom } : wine
  })
}

/** Without the picked wines of a file that just went into the cellar. */
export function withoutHeld(held: readonly HeldWine[], gone: readonly Wine[]): HeldWine[] {
  const ids = new Set(gone.map((wine) => wine.id))
  const keys = new Set(gone.map(wineKey))
  return held.filter((wine) => !ids.has(wine.id) && !(wine.fromFile && keys.has(wineKey(wine))))
}

/**
 * What waits after someone brought a guest's wines into this account: `went` fitted, the rest of
 * `offered` is held with what the account held before. Only the picked ones are matched with an earlier pick.
 */
export function holdOffered(held: readonly HeldWine[], offered: readonly HeldWine[], went: readonly HeldWine[]): HeldWine[] {
  const offeredIds = new Set(offered.map((wine) => wine.id))
  const rest = offered.filter((wine) => !went.includes(wine))
  const before = withoutHeld(held.filter((wine) => !offeredIds.has(wine.id)), went.filter((wine) => wine.fromFile))
  const recorded = rest.filter((wine) => !wine.fromFile)
  return mergeHeld([...recorded, ...before], setApart(rest.filter((wine) => wine.fromFile), went)).wines
}

/**
 * A guest's offered wines against a free account's cellar (#897). `fits` goes in now and `waits` is held for Pro.
 * The rest needs nothing: an earlier try got it in, or it was picked from a file and the cellar has exactly that wine.
 */
export function splitOffer(offered: readonly HeldWine[], cellar: readonly CellarWine[]): { fits: HeldWine[]; waits: HeldWine[] } {
  const { missing } = compareHeld(offered, cellar)
  const fits = winesWithinFreeCellar(missing, freeRoom(cellar))
  return { fits, waits: missing.filter((wine) => !fits.includes(wine)) }
}

/**
 * What the offer calls the limit: the one list all its wines are for. With both kinds it is the account,
 * because the count it gives is then of both.
 */
export function offerList({ fits, waits }: { fits: readonly HeldWine[]; waits: readonly HeldWine[] }): 'cellar' | 'wishlist' | 'account' {
  const bottles = [...fits, ...waits].filter((wine) => wine.status === 'wishlist').length
  if (bottles === 0) return 'cellar'
  return bottles === fits.length + waits.length ? 'wishlist' : 'account'
}

/** The tap added none, because the account filled up after the sheet was drawn. */
export function fullNow(count: number): string {
  return `Your free account is full now. ${count === 1 ? 'The wine stays' : `The ${count.toLocaleString()} wines stay`} on this device and ${count === 1 ? 'goes' : 'go'} in as soon as you go Pro.`
}

/**
 * After a try that failed and then "Not now" on the offer (#946). `unsure`: no answer came, so some may be in.
 * `next`: they are offered again at the next launch, wait for Pro, or stay here; null when none of that is certain.
 */
export function notAdded(count: number, unsure: boolean, next: 'asked' | 'pro' | 'here' | null): string {
  const one = count === 1
  const said = unsure ? `We couldn't tell if your ${one ? 'wine was' : 'wines were'} added.` : `Your ${one ? "wine wasn't" : "wines weren't"} added.`
  const what = next === 'asked'
    ? "we'll ask again next time you open Decanti."
    : next === 'pro'
      ? `${one ? 'it goes' : 'they go'} in as soon as you go Pro.`
      : next === 'here' ? `${one ? "it's" : "they're"} still on this device.` : null
  if (what === null) return said
  return unsure ? `${said} If not, ${what}` : `${said} ${what[0].toUpperCase()}${what.slice(1)}`
}

/** What happens to the ones that didn't go in. */
export function othersWait(count: number): string {
  return `${count === 1 ? 'The other one stays' : `The other ${count.toLocaleString()} stay`} on this device and ${count === 1 ? 'goes' : 'go'} in as soon as you go Pro.`
}

/** An import's wines without the ones that arrived in the cellar since the file was read. `before`: the ids it had then. */
export function stillNew(picked: readonly Wine[], cellar: readonly Wine[], before: ReadonlySet<string>): Wine[] {
  const keys = new Set(cellar.filter((wine) => !before.has(wine.id)).map(wineKey))
  return picked.filter((wine) => !keys.has(wineKey(wine)))
}

/** What `history_import_completed` reports, or null when nothing was imported and the phone kept nothing: then nothing completed. */
export function importCompleted(source: ImportSource, imported: number, held_back: number, pro: boolean) {
  return imported > 0 || held_back > 0 ? { source, imported, held_back, pro } : null
}

/** How many wines "Go Pro, import all" brought, by the kind of file they came from. */
export function arrivedImports(wines: readonly HeldWine[]): { source: ImportSource; count: number }[] {
  const counts = new Map<ImportSource, number>()
  for (const { importedFrom } of wines) if (importedFrom) counts.set(importedFrom, (counts.get(importedFrom) ?? 0) + 1)
  return [...counts].map(([source, count]) => ({ source, count }))
}
