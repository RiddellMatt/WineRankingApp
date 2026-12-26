import type { WineDraft } from '../types'
import { resolveWinePrices } from './winePrice'

/** What the wine form holds that a person typed or rated, as the fields hold it. */
export interface WineFormInput {
  name: string
  winery: string
  vintage: string
  varietal: string
  region: string
  glassPrice: string
  bottlePrice: string
  purchasedAt: string
  notes: string
  tastingTags: readonly string[]
  ratingEnjoyment: number
  ratingValue: number
}

/** The form's fields as it opens, for a new wine (null), a prefilled one or an edit. */
export function openingWineInput(initial: WineDraft | null): WineFormInput {
  const { glassPrice, bottlePrice } = resolveWinePrices(initial ?? {})
  return {
    name: initial?.name ?? '',
    winery: initial?.winery ?? '',
    vintage: initial?.vintage?.toString() ?? '',
    varietal: initial?.varietal ?? '',
    region: initial?.region ?? '',
    glassPrice: glassPrice != null ? String(glassPrice) : '',
    bottlePrice: bottlePrice != null ? String(bottlePrice) : '',
    purchasedAt: initial?.purchasedAt ?? '',
    notes: initial?.notes ?? '',
    tastingTags: initial?.tastingTags ?? [],
    ratingEnjoyment: initial?.ratingEnjoyment ?? initial?.rating ?? 0,
    ratingValue: initial?.ratingValue ?? 0,
  }
}

/** Something typed or rated that closing the form would throw away. */
export function hasUnsavedWine(initial: WineDraft | null, now: WineFormInput): boolean {
  const before = openingWineInput(initial)
  // A tag tapped off and on again moves to the end; that isn't a change.
  const comparable = (input: WineFormInput) => ({ ...input, tastingTags: [...input.tastingTags].sort().join('\n') })
  const [was, is] = [comparable(before), comparable(now)]
  return (Object.keys(was) as (keyof WineFormInput)[]).some((field) => was[field] !== is[field])
}
