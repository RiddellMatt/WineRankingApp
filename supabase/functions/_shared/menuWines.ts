/** What the menu and shelf prompts ask for, one per wine. Any field can be missing or "null". */
export interface AiWine {
  vintage?: string
  varietal?: string | null
  region?: string | null
  type?: string | null
  winery?: string
  name?: string
  price?: string | null
  description?: string | null
}

const WINE_TYPES = ['Red', 'White', 'Rosé', 'Sparkling', 'Orange', 'Dessert', 'Fortified']

export function cleanField(value: unknown): string {
  const text = value == null ? '' : String(value).trim()
  return /^(null|unknown|n\/a)$/i.test(text) ? '' : text
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** One of the app's types however it was written ("rose"), or null. Never a guess. */
export function cleanType(value: unknown): string | null {
  const text = plain(cleanField(value))
  return WINE_TYPES.find((type) => plain(type) === text) ?? null
}

/** Grape, region and type from a shelf label, as the blurb the app matches on. */
export function shelfDescription(w: AiWine): string | null {
  const parts = [cleanField(w.varietal), cleanField(w.region), cleanField(w.type)].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : null
}

/**
 * Grape, region and type of a wine on a menu (#537), next to the menu's own
 * blurb, not in it: older apps show the blurb on the card and ignore these.
 */
export function menuDetails(w: AiWine): { varietal: string | null; region: string | null; type: string | null } {
  return { varietal: cleanField(w.varietal) || null, region: cleanField(w.region) || null, type: cleanType(w.type) }
}
