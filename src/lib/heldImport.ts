import type { Wine } from '../types'
import type { HeldWine } from './heldBackWines'
import { importIdentity, type ImportSource } from './wineImport'

/**
 * Which wines wait on the phone for Pro (#877). A file picked again gives the
 * same wines new ids, so they are matched by what they are as well: the server
 * refuses a batch with one id twice, and nobody wants a wine twice.
 */
function wineKey(wine: Wine): string {
  const key = `${wine.status === 'wishlist' ? 'wishlist' : 'tried'}|${importIdentity(wine)}`
  // "Cabernet Sauvignon" with no producer can be anyone's: only the same row of the same file is the same wine.
  return wine.winery?.trim() ? key : `${key}|${wine.ratingEnjoyment}|${wine.triedOn ?? ''}`
}

/**
 * Adds an import's wines to the ones already held; a wine that is held already
 * stays as it is. Two wines of the same pick are never matched with each other.
 * `from` marks them as picked with "Go Pro, import all"; without it the mark
 * goes, because the import itself has reported them. `added`: the new ids.
 */
export function mergeHeld(held: readonly HeldWine[], picked: readonly Wine[], from?: ImportSource): { wines: HeldWine[]; added: string[] } {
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
    } else wines[index] = { ...wines[index], importedFrom: from }
  }
  return { wines, added }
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

/** How many wines "Go Pro, import all" brought, by the kind of file they came from. */
export function arrivedImports(wines: readonly HeldWine[]): { source: ImportSource; count: number }[] {
  const counts = new Map<ImportSource, number>()
  for (const { importedFrom } of wines) if (importedFrom) counts.set(importedFrom, (counts.get(importedFrom) ?? 0) + 1)
  return [...counts].map(([source, count]) => ({ source, count }))
}
