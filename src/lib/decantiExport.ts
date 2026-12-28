import type { Wine } from '../types'
import { normalizeWine } from './ranking'

/** The wines in a file saved with Export, the last one for each id. Throws when it isn't one. */
export function parseDecantiExport(text: string): Wine[] {
  const rows: unknown = JSON.parse(text)
  if (!Array.isArray(rows)) throw new Error('not an array')
  const byId = new Map<string, Wine>()
  for (const row of rows as (Partial<Wine> | null)[]) {
    if (row && typeof row.id === 'string' && typeof row.name === 'string') byId.set(row.id, normalizeWine(row))
  }
  if (rows.length > 0 && byId.size === 0) throw new Error('no wines in it')
  return [...byId.values()]
}
