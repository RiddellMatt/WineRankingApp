import { STORAGE_PREFIX } from '../brand'

/**
 * A 6-digit code emailed to confirm an address (#931): for a new account, or for
 * a guest saving theirs. Its address is kept on the phone, never the password, so
 * the code screen comes back when the app was closed while the person was in Mail.
 * Nothing here is used while "Confirm email" is off in Supabase: no code is sent.
 */
const KEY = `${STORAGE_PREFIX}.email-code.v1`

export type EmailCodeFlow = 'signup' | 'guest_save'

export interface EmailCode {
  flow: EmailCodeFlow
  email: string
  /** When the last code was asked for, by this phone's clock. 0 when it doesn't know. */
  sentAt: number
  /** The guest who is saving their account. */
  userId?: string
  /** They closed the code screen: a card offers it instead of the screen opening by itself. */
  closed?: true
  /** The guest then entered another address, so this one was a mistake: nothing leads back to it. */
  mistyped?: true
  /** A code that was sent off and got no answer: it may have been accepted, and each works once. */
  unanswered?: string
  /** The last code came from "Forgot password?"'s email, because the first may have been used up. */
  byReset?: true
  /** The server's answer to the sign-up showed that the address has an account already, so it sent no code. */
  noCode?: true
}

/** A code was accepted, but not for the guest on this phone (#1081). Its address is taken now, so another code can't help. */
export const CODE_SAVED_NOTHING = "That code didn't save your account. Your wines are still here. Use a different email to save them."

/** Supabase sends one code a minute. */
export const CODE_WAIT_SECONDS = 60

export function loadEmailCode(): EmailCode | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as EmailCode | null
    if (!saved || typeof saved.email !== 'string' || !saved.email) return null
    if (saved.flow !== 'signup' && !(saved.flow === 'guest_save' && saved.userId)) return null
    return { ...saved, sentAt: Number(saved.sentAt) || 0 }
  } catch {
    return null
  }
}

export function saveEmailCode(code: EmailCode | null): void {
  try {
    if (code) {
      localStorage.setItem(KEY, JSON.stringify(code))
      return
    }
  } catch {
    // Too full for the new one: an older address must not come back in its place.
  }
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Storage blocked: nothing was kept either.
  }
}

const PASSWORD_KEY = `${STORAGE_PREFIX}.choose-password.v1`

/**
 * The addresses whose sign-up code was sent off, until their password is set. The server drops any password from
 * before the code when it accepts it, so these accounts may have none (#1049). One for each address: one
 * person's never replaces or clears another's on the same phone.
 */
export type PasswordNotes = Record<string, true>

/** Kept on this phone after a sign-up code, also after a restart. */
export function loadPasswordNotes(): PasswordNotes {
  try {
    const saved = JSON.parse(localStorage.getItem(PASSWORD_KEY) ?? 'null') as PasswordNotes | null
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

export function savePasswordNotes(notes: PasswordNotes): void {
  try {
    if (Object.keys(notes).length === 0) return localStorage.removeItem(PASSWORD_KEY)
    const value = JSON.stringify(notes)
    try {
      localStorage.setItem(PASSWORD_KEY, value)
    } catch {
      // Too full: this matters more than finding the code screen again.
      localStorage.removeItem(KEY)
      localStorage.setItem(PASSWORD_KEY, value)
    }
  } catch {
    // Storage blocked: it holds until the app closes.
  }
}

/** Seconds until another code may be asked for. A clock that was set back never makes it more than a minute. */
export function secondsToWait(sentAt: number, now = Date.now()): number {
  return Math.min(CODE_WAIT_SECONDS, Math.max(0, Math.ceil((sentAt + CODE_WAIT_SECONDS * 1000 - now) / 1000)))
}

/** Supabase keeps addresses in lower case. */
export const addressKey = (email: string): string => email.trim().toLowerCase()
export const sameAddress = (a: string, b: string): boolean => addressKey(a) === addressKey(b)
