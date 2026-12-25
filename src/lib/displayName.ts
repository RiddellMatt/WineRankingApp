import { STORAGE_PREFIX } from '../brand'

/** What a person is called until they choose a name. The sign-up functions in the database use the same words. */
export const NEUTRAL_NAME = 'Wine lover'

/** The person's own name as their own screens show it. */
export function ownDisplayName(name: string | null | undefined): string {
  return name?.trim() || NEUTRAL_NAME
}

/** Where the phone keeps each account's answer to the card that asks for a name (`namePrompt.ts`). */
export const NAME_PROMPT_PREFIX = `${STORAGE_PREFIX}.name-prompt.`
