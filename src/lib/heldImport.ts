import type { Wine } from '../types'
import type { HeldWine } from './heldBackWines'
import { importIdentity, type ImportSource } from './wineImport'
import { findCellarDuplicate } from './winePours'
import { isGrapeOrRegionOnly } from './wineWords'

/**
 * Which wines wait on the phone for Pro (#877). A file picked again gives the
 * same wines new ids, so they are matched by what they are as well: the server
 * refuses a batch with one id twice, and nobody wants a wine twice.
 */
function wineKey(wine: Wine): string {
  const key = `${wine.status === 'wishlist' ? 'wishlist' : 'tried'}|${importIdentity(wine)}`
  if (wine.winery?.trim() || !isGrapeOrRegionOnly(wine.name, wine.region)) return key
  // "Cabernet Sauvignon" with no producer can be anyone's: only the same tasting is the same wine.
  return `${key}|${wine.triedOn ?? wine.ratingEnjoyment}`
}

/**
 * Adds an import's wines to the ones already held. A wine that is held already
 * keeps its id and takes what the file says now. Two wines of the same pick are never matched with each other.
 * `from` marks them as picked with "Go Pro, import all"; without it the mark
 * goes, because the import itself has reported them. `added`: the new ids.
 */
export function mergeHeld(held: readonly HeldWine[], picked: readonly HeldWine[], from?: ImportSource): { wines: HeldWine[]; added: string[] } {
  const wines = [...held]
  const at = new Map<string, number>()
  held.forEach((wine, index) => {
    if (!at.has(wineKey(wine))) at.set(wineKey(wine), index)
    at.set(wine.id, index)
  })
  const added: string[] = []
  for (const wine of picked) {
    const index = at.get(wine.id) ?? at.get(wineKey(wine))
    if (index === undefined) {
      wines.push({ ...wine, importedFrom: from })
      added.push(wine.id)
    } else wines[index] = { ...wine, id: wines[index].id, importedFrom: from }
  }
  return { wines, added }
}

/** What a cellar's wine is recognised by. */
export type CellarWine = Pick<Wine, 'id' | 'name' | 'winery' | 'vintage' | 'region' | 'status'>

/**
 * Held wines against the account's cellar, matched as the importer does.
 * `sent`: an upload that was cut short got them in, so they aren't sent over
 * what was changed since. `already`: the cellar has that wine from elsewhere.
 */
export function compareHeld(held: readonly HeldWine[], cellar: readonly CellarWine[]): { missing: HeldWine[]; sent: HeldWine[]; already: HeldWine[] } {
  const inCellar = new Set(cellar.map((wine) => wine.id))
  const heldIds = new Set(held.map((wine) => wine.id))
  // Not with each other: the importer has told the wines of one file apart.
  const others = cellar.filter((wine) => !heldIds.has(wine.id)) as Wine[]
  const result = { missing: [] as HeldWine[], sent: [] as HeldWine[], already: [] as HeldWine[] }
  for (const wine of held) {
    const apart = wine.apartFrom
    const from = apart ? others.filter((other) => !apart.includes(other.id)) : others
    if (inCellar.has(wine.id)) result.sent.push(wine)
    else if (findCellarDuplicate(from, wine)) result.already.push(wine)
    else result.missing.push(wine)
  }
  return result
}

/** The wines of an import that wait, each with the ones of the same file that go in now and could be taken for it. */
export function setApart(later: readonly Wine[], now: readonly Wine[]): HeldWine[] {
  return later.map((wine) => {
    const apartFrom = now.filter((other) => findCellarDuplicate([other], wine)).map((other) => other.id)
    return apartFrom.length > 0 ? { ...wine, apartFrom } : wine
  })
}

/** Without the wines that just went into the cellar. */
export function withoutHeld(held: readonly HeldWine[], gone: readonly Wine[]): HeldWine[] {
  const ids = new Set(gone.map((wine) => wine.id))
  const keys = new Set(gone.map(wineKey))
  return held.filter((wine) => !ids.has(wine.id) && !keys.has(wineKey(wine)))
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
