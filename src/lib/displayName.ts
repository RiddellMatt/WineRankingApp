import { STORAGE_PREFIX } from '../brand'

/** What a person is called until they choose a name. The sign-up functions in the database use the same words. */
export const NEUTRAL_NAME = 'Wine lover'

/** The person's own name as their own screens show it. */
export function ownDisplayName(name: string | null | undefined): string {
  return name?.trim() || NEUTRAL_NAME
}

/**
 * The name behind the header's avatar. Until the profile is read, the sign-in's
 * name stands in, and without one "You": the person may well have chosen a name.
 */
export function headerName(profile: { displayName: string } | null, signInName?: string): string {
  return profile ? ownDisplayName(profile.displayName) : signInName?.trim() || 'You'
}

/** Where the phone keeps each account's answer to the card that asks for a name (`namePrompt.ts`). */
export const NAME_PROMPT_PREFIX = `${STORAGE_PREFIX}.name-prompt.`
