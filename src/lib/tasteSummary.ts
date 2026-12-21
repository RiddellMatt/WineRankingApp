import { TASTE_AXES, type TasteProfile } from '../types'

/**
 * One line for a menu result card ("Light · Dry · Acidic"), read from the same
 * taste data and end labels as the `TasteDisplay` sliders, with the same split:
 * below 50 reads as the left end label, 50 and above as the right one. There is
 * no middle word, so the line never disagrees with the sliders under it.
 */

/** The word for one axis value, or null when the axis has no value. */
export function tasteWord(key: keyof TasteProfile, value: number | null | undefined): string | null {
  if (value == null || Number.isNaN(value)) return null
  const axis = TASTE_AXES.find((a) => a.key === key)
  if (!axis) return null
  return value < 50 ? axis.left : axis.right
}

/** The axes the sliders show, in the same order, joined into one line. Empty when there is no taste data. */
export function tasteSummaryLine(taste: TasteProfile | null | undefined): string {
  if (!taste) return ''
  return TASTE_AXES.map((a) => tasteWord(a.key, taste[a.key]))
    .filter((w): w is string => w != null)
    .join(' · ')
}

/** Toggle one key in a set of open cards, returning a new set. */
export function toggleKey(prev: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(prev)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}
