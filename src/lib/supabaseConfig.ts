import { isTestServer, testServer } from './testServer'
import { MIN_PASSWORD_LENGTH } from './passwordRule'

const PLACEHOLDER_KEY = 'your-anon-key-here'
const PLACEHOLDER_URL = 'YOUR_PROJECT_REF'

/** Project URL only — not the PostgREST `/rest/v1` endpoint. */
export function normalizeSupabaseProjectUrl(raw?: string): string | undefined {
  if (!raw) return undefined
  let url = raw.trim()
  url = url.replace(/\/rest\/v1\/?$/i, '')
  url = url.replace(/\/+$/, '')
  return url || undefined
}

export function getSupabaseEnv(): { url?: string; anonKey?: string } {
  const test = testServer()
  if (test) return test
  const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()
  return {
    url: normalizeSupabaseProjectUrl(rawUrl),
    anonKey: anonKey || undefined,
  }
}

/**
 * A key the app may ship with: the legacy anon JWT (eyJ…) or a publishable
 * key (sb_publishable_…). Secret keys (sb_secret_…) never belong in the client.
 */
export function isClientSupabaseKey(key: string): boolean {
  return key.startsWith('eyJ') || key.startsWith('sb_publishable_')
}

export function looksLikePlaceholderConfig(url?: string, anonKey?: string): boolean {
  const trimmedUrl = url?.trim() ?? ''
  const trimmedKey = anonKey?.trim() ?? ''
  if (!trimmedUrl || !trimmedKey) return true
  if (trimmedUrl.includes(PLACEHOLDER_URL)) return true
  if (trimmedKey === PLACEHOLDER_KEY) return true
  if (!trimmedUrl.includes('.supabase.co')) return !isTestServer(trimmedUrl, trimmedKey)
  if (!isClientSupabaseKey(trimmedKey)) return true
  return false
}

/**
 * Ping Supabase Auth to catch wrong/expired anon keys, and a missing
 * connection, before signing in. No answer within `timeoutMs` counts as none.
 */
export async function verifySupabaseConnection(
  url: string,
  anonKey: string,
  timeoutMs?: number,
): Promise<string | null> {
  const abort = new AbortController()
  const timer = timeoutMs ? setTimeout(() => abort.abort(), timeoutMs) : undefined
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      cache: 'no-store',
      signal: abort.signal,
    })
    if (res.ok) return null
    // A proxy or firewall can answer 401 or 403 too; only Supabase's own refusal names the key.
    if ((res.status === 401 || res.status === 403) && (await refusesApiKey(res))) return 'invalid_api_key'
    return `http_${res.status}`
  } catch {
    return 'network_error'
  } finally {
    clearTimeout(timer)
  }
}

async function refusesApiKey(res: Response): Promise<boolean> {
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null
  return /\bapi key|invalid authentication credentials/i.test(String(body?.message ?? ''))
}

/** What to say when this build can't use the server. Null when it only can't be reached right now. */
export function friendlySupabaseConfigError(code: string | null): string | null {
  switch (code) {
    case 'missing':
      return (
        'Cloud sign-in is not configured on this build. Add VITE_SUPABASE_URL and ' +
        'VITE_SUPABASE_ANON_KEY to .env.local, then run npm run cap:sync and rebuild the app.'
      )
    case 'placeholder':
      return (
        'This build still has placeholder Supabase settings. Copy .env.example to .env.local, ' +
        'paste your real anon key from Supabase → Project Settings → API, then rebuild.'
      )
    case 'invalid_api_key':
      return (
        'Invalid Supabase API key in this build. In Supabase → Project Settings → API, copy the ' +
        'anon public key into .env.local (and the Codemagic decanti_env group), then rebuild.'
      )
    default:
      return null
  }
}

/** A request that got no answer, for the forms. "Try it first", Apple and Google show a notice instead (authWayIn.ts). */
export const COULD_NOT_REACH = "Couldn't reach Decanti. Check your connection and try again."

/** The browser's own words for a request that got no answer: Chrome's, then Safari's. */
export function isNetworkFailure(message: string): boolean {
  return /failed to fetch|network ?error|load failed|network connection was lost|connection appears to be offline/i.test(message)
}

/** Sign-in before the address was confirmed. The code screen opens with it (#931). */
export const EMAIL_NOT_CONFIRMED = 'Confirm your email first. Send yourself a code and enter it here.'

/**
 * Email sign-in and sign-up errors in plain words. Supabase's own messages
 * ("Invalid login credentials") read like system errors.
 */
export function friendlyEmailAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. Check both and try again."
  }
  if (/email not confirmed/i.test(message)) return EMAIL_NOT_CONFIRMED
  if (/already registered|already been registered|user already exists/i.test(message)) {
    return 'There is already an account with this email. Sign in instead.'
  }
  if (/password should be at least|password.*(short|characters)/i.test(message)) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`
  }
  if (/rate limit|too many requests|for security purposes/i.test(message)) {
    return 'Too many tries in a row. Wait a minute, then try again.'
  }
  if (isNetworkFailure(message)) return COULD_NOT_REACH
  if (/not authorized|error sending|smtp/i.test(message)) {
    return "We couldn't send the email right now. Try again in a little while."
  }
  if (/unable to validate email|invalid email|email address .* invalid/i.test(message)) {
    return "That email address doesn't look right. Check it and try again."
  }
  return friendlyAuthError(message)
}

export const RESET_LINK_FAILED =
  "That reset link didn't work. It may have expired or been used already, or it was opened on another device. Ask for a new link below."

export const RESET_CODE_FAILED = "That code didn't work. Check the digits, or send a new code."

/** A reset code typed in the app: a wrong or used-up code, or a limit. */
export function friendlyResetCodeError(message: string): string {
  if (/expired|invalid|otp|token|not found/i.test(message)) return RESET_CODE_FAILED
  return friendlyEmailAuthError(message)
}

/**
 * The code that confirms an address (#931), typed or asked for. Only the server's own refusal of the code reads
 * as a wrong one: anything else leaves the digits in the boxes, and never shows a raw message.
 */
export function friendlyEmailCodeError(error: { message: string; code?: string } | null): string {
  if (!error) return GUEST_FAILED
  if (error.code === 'otp_expired' || /token has expired or is invalid/i.test(error.message)) return RESET_CODE_FAILED
  const words = friendlyEmailAuthError(error.message)
  return words === error.message ? GUEST_FAILED : words
}

/** Seconds until Supabase sends this person another email, when that is why it refused. Null for any other answer. */
export function secondsUntilNextEmail(error: { message: string } | null): number | null {
  const seconds = /only request this after (\d+) seconds?/i.exec(error?.message ?? '')?.[1]
  return seconds === undefined ? null : Number(seconds)
}

/** The password sent is the one the account has already. */
export function isSamePassword(error: { message: string; code?: string } | null): boolean {
  return error !== null && (error.code === 'same_password' || /different from the old password/i.test(error.message))
}

/** Password reset errors: the email link, then saving the new password. */
export function friendlyPasswordResetError(message: string): string {
  if (
    /expired|invalid or has|otp|flow state|code verifier|code_verifier|session missing|access_denied/i.test(
      message,
    )
  ) {
    return RESET_LINK_FAILED
  }
  if (/different from the old password|same.*password/i.test(message)) {
    return "That's your current password. Choose a different one."
  }
  if (/weak|pwned|easy to guess/i.test(message)) {
    return 'That password is too easy to guess. Try a longer one.'
  }
  return friendlyEmailAuthError(message)
}

/** Shown when a guest tries to save with an Apple, Google or email login that already has an account. */
export const IDENTITY_ALREADY_USED =
  'That login already has a Decanti account. Sign in to it instead, and we will offer to bring your wines over.'

export const GUEST_FAILED = "That didn't work. Try again in a moment."

/** Why "Try it first" failed, once a missing connection is ruled out. */
export function friendlyGuestError(message: string): string {
  return /anonymous sign-ins are disabled|anonymous_provider_disabled|invalid api key/i.test(message)
    ? friendlyAuthError(message)
    : GUEST_FAILED
}

export function friendlyAuthError(message: string): string {
  if (isNetworkFailure(message)) return COULD_NOT_REACH
  if (/identity.*already.*(linked|exists)|identity_already_exists|already been registered|email_exists/i.test(message)) {
    return IDENTITY_ALREADY_USED
  }
  if (/manual linking is disabled|manual_linking_disabled/i.test(message)) {
    return 'Saving a guest account is turned off for now. Try again later.'
  }
  if (/anonymous sign-ins are disabled|anonymous_provider_disabled/i.test(message)) {
    return "Trying Decanti without an account isn't available right now. Sign in or create an account to continue."
  }
  if (/invalid api key/i.test(message)) {
    return (
      friendlySupabaseConfigError('invalid_api_key') ??
      'Invalid Supabase API key. Update VITE_SUPABASE_ANON_KEY and rebuild the app.'
    )
  }
  if (/flow state|pkce code verifier|pkce_code_verifier/i.test(message)) {
    return (
      'Sign-in timed out or was interrupted. Force-close the app, reopen it, and tap Continue with Google once — ' +
      'finish login in the browser tab that opens, then wait to return to Decanti automatically.'
    )
  }
  if (/400|malformed|disallowed_useragent/i.test(message)) {
    return (
      'Google blocked sign-in in the in-app browser. Update the app (latest build uses Chrome for Google login), ' +
      'then try again.'
    )
  }
  if (/provider.*not enabled|unsupported provider|apple.*not configured|validation failed/i.test(message)) {
    return (
      'Sign in with Apple is not enabled for this Supabase project yet. In Supabase → Authentication → Providers → Apple, ' +
      'turn it on and add your Apple Services ID, Team ID, Key ID, and .p8 secret. See mobile/APPLE_SIGN_IN.md in the repo.'
    )
  }
  return message
}
