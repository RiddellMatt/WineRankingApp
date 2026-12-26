import type { TasteProfile, WineType } from '../types'
import type { Pour } from './winePours'

/** Everything a person can change on the wine form, as the form holds it. */
export interface WineFormInput {
  name: string
  winery: string
  vintage: string
  type: WineType | null
  varietal: string
  region: string
  glassPrice: string
  bottlePrice: string
  purchasedAt: string
  notes: string
  tastingTags: readonly string[]
  ratingEnjoyment: number
  ratingValue: number
  triedOn: string | null
  /** "Had it again". */
  pours: readonly Pour[]
  photos: readonly string[]
  /** "Drank with". */
  withFriendIds: readonly string[]
  /** Null while it is the typical profile, which follows the grape and type by itself. */
  taste: TasteProfile | null
  /** Answers to "Which did you like more?". */
  comparedWithIds: readonly string[]
}

/** Whether closing the form would throw away a change made since it opened. */
export function hasUnsavedWine(opened: WineFormInput, now: WineFormInput): boolean {
  // A tag or friend tapped off and on again moves to the end; that isn't a change.
  const comparable = (input: WineFormInput) => ({
    ...input,
    tastingTags: [...input.tastingTags].sort(),
    withFriendIds: [...input.withFriendIds].sort(),
  })
  const [was, is] = [comparable(opened), comparable(now)]
  return (Object.keys(was) as (keyof WineFormInput)[]).some((field) => JSON.stringify(was[field]) !== JSON.stringify(is[field]))
}
