import { isPlaceholderDisplayName } from './appleSignIn'
import { NAME_PROMPT_PREFIX, NEUTRAL_NAME } from './displayName'

/**
 * The card on Profile and Friends that asks a signed-in person to choose the
 * name friends see, while theirs is one nobody chose (#610).
 */

/** "Not now" hides the card this long, per account on this phone. */
export const NAME_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

/** Which kind of name nobody chose this is, or null for a real one. */
type UnchosenName = 'blank' | 'neutral' | 'old-default'

interface NamedProfile {
  id: string
  displayName: string
  email?: string
}

function unchosenName(profile: NamedProfile, signInEmail?: string): UnchosenName | null {
  const name = profile.displayName?.trim() ?? ''
  if (!name) return 'blank'
  if (name === NEUTRAL_NAME) return 'neutral'
  const emails = [profile.email, signInEmail]
  return emails.some((email) => isPlaceholderDisplayName(name, email ?? '')) ? 'old-default' : null
}

/** What this account last answered: `later:<when>` or `kept:<kind of name>`. Never the name itself. */
export function namePromptKey(userId: string): string {
  return `${NAME_PROMPT_PREFIX}${userId}`
}

/** Stands in where the phone's storage can't be written, until the app closes. */
const answers = new Map<string, string>()

function answer(userId: string, value: string): void {
  answers.set(userId, value)
  try {
    localStorage.setItem(namePromptKey(userId), value)
  } catch {
    // Private mode or a blocked storage API.
  }
}

function lastAnswer(userId: string): string {
  try {
    return localStorage.getItem(namePromptKey(userId)) ?? answers.get(userId) ?? ''
  } catch {
    return answers.get(userId) ?? ''
  }
}

export function snoozeNamePrompt(userId: string, now = Date.now()): void {
  answer(userId, `later:${now}`)
}

/** A name was saved. If it is still one the card asks about, the person wants it: don't ask again. */
export function noteNameSaved(profile: NamedProfile, signInEmail?: string): void {
  const kind = unchosenName(profile, signInEmail)
  if (kind) answer(profile.id, `kept:${kind}`)
}

export function namePromptShouldShow(input: {
  /** The signed-in account's own profile, or null while it hasn't been read. */
  profile: NamedProfile | null
  signInEmail?: string
  guest: boolean
  guideOpen: boolean
  now?: number
}): boolean {
  const { profile, signInEmail, guest, guideOpen, now = Date.now() } = input
  if (!profile || guest || guideOpen) return false
  const kind = unchosenName(profile, signInEmail)
  if (!kind) return false
  const [what, detail] = lastAnswer(profile.id).split(':')
  if (what === 'kept') return detail !== kind
  // A clock moved far back or ahead ends the snooze.
  if (what === 'later') return !(Math.abs(now - Number(detail)) < NAME_PROMPT_SNOOZE_MS)
  return true
}
