import { TASTE_AXES, type TasteProfile } from '../types'

/**
 * One line for a menu result card ("Medium body · Dry · Acidic"), read from
 * the same taste data and end labels as the `TasteDisplay` sliders.
 *
 * The sliders bold the left label below 50 and the right label from 50. The
 * line keeps that split, but a value close to 50 (where the pill sits in the
 * middle of the track) reads as "Medium" rather than claiming one end.
 */
export const TASTE_MID_LOW = 40
export const TASTE_MID_HIGH = 60

const MID_WORDS: Record<keyof TasteProfile, string> = {
  body: 'Medium body',
  tannin: 'Medium tannin',
  sweetness: 'Off-dry',
  acidity: 'Medium acidity',
  fizz: 'Light fizz',
}

/** The word for one axis value, or null when the axis has no value. */
export function tasteWord(key: keyof TasteProfile, value: number | null | undefined): string | null {
  if (value == null || Number.isNaN(value)) return null
  const axis = TASTE_AXES.find((a) => a.key === key)
  if (!axis) return null
  if (value >= TASTE_MID_LOW && value <= TASTE_MID_HIGH) return MID_WORDS[key]
  return value < 50 ? axis.left : axis.right
}

/** The axes the sliders show, in the same order, joined into one line. Empty when there is no taste data. */
export function tasteSummaryLine(taste: TasteProfile | null | undefined): string {
  if (!taste) return ''
  return TASTE_AXES.map((a) => tasteWord(a.key, taste[a.key]))
    .filter((w): w is string => w != null)
    .join(' · ')
}
