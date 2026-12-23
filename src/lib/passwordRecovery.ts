import { keepGuestWines } from './endedAccount'
import { getSavedAccount, getSupabase } from './supabase'
import { COULD_NOT_REACH, friendlyPasswordResetError } from './supabaseConfig'
import { isPasswordResetUrl, parsePasswordResetParams } from './passwordReset'

/** A reset link signed someone in: they choose a new password next. */
export const PASSWORD_RECOVERY_EVENT = 'decanti:password-recovery'
/** A reset link failed: the sign-in screen offers a new one. */
export const RESET_LINK_ERROR_EVENT = 'decanti:reset-link-error'

/*
 * A link can open the app before React mounts (cold start), so the outcome is
 * kept here as well as sent as an event. AuthContext reads it on mount.
 */
let recoveryPending = false
let pendingLinkError: string | null = null
const attempted = new Set<string>()

export function takePendingRecovery(): boolean {
  const pending = recoveryPending
  recoveryPending = false
  return pending
}

export function takePendingResetLinkError(): string | null {
  const error = pendingLinkError
  pendingLinkError = null
  return error
}

export function notePasswordRecovery(): void {
  recoveryPending = true
  window.dispatchEvent(new CustomEvent(PASSWORD_RECOVERY_EVENT))
}

function noteLinkError(message: string): void {
  pendingLinkError = message
  window.dispatchEvent(new CustomEvent(RESET_LINK_ERROR_EVENT, { detail: message }))
}

/**
 * Sign in from a password reset link. In the app that is the
 * `com.northline.decanti://reset-password` link from reset-password.html. In a
 * browser it is the page's own address: Supabase handles a `code` there by
 * itself, so only the token from the custom email template and errors are read.
 * Returns true when the URL was a reset link.
 */
export async function completePasswordResetFromUrl(url: string, native: boolean): Promise<boolean> {
  if (native && !isPasswordResetUrl(url)) return false
  const { code, tokenHash, error } = parsePasswordResetParams(url)
  if (!native && !tokenHash && !(error && /type=recovery|otp_expired/.test(url))) return false

  const key = tokenHash ?? code ?? error ?? url
  if (attempted.has(key)) return true
  attempted.add(key)

  if (!native) {
    // Drop the one-time token from the address bar.
    window.history.replaceState(null, '', window.location.pathname)
  }

  if (error) {
    noteLinkError(friendlyPasswordResetError(error))
    return true
  }

  // Tried without a connection, the link would be used up for nothing (#452).
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    attempted.delete(key)
    noteLinkError(COULD_NOT_REACH)
    return true
  }

  // It may sign in to another account than the guest's: keep their wines to bring over.
  const saved = await getSavedAccount().catch(() => null)
  if (saved?.guest && saved.id) keepGuestWines(saved.id)

  const auth = getSupabase().auth
  const result = tokenHash
    ? await auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
    : code
      ? await auth.exchangeCodeForSession(code)
      : null

  if (!result) {
    noteLinkError(friendlyPasswordResetError('expired'))
  } else if (result.error) {
    noteLinkError(friendlyPasswordResetError(result.error.message))
  } else {
    // Supabase also sends PASSWORD_RECOVERY, but only to listeners that exist yet.
    notePasswordRecovery()
  }
  return true
}
