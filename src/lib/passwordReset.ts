import { APP_SCHEME, SITE_URL } from '../brand'

/**
 * Password reset emails link here. Email apps open links in a browser, and a
 * browser will not always follow a custom-scheme redirect from Supabase, so this
 * https page passes the link on to the app (and explains itself on a computer).
 * Must be listed in Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export const PASSWORD_RESET_PAGE = new URL('reset-password.html', SITE_URL).toString()

/** The app link that page opens: `com.northline.decanti://reset-password?…`. */
export const MOBILE_RESET_REDIRECT = `${APP_SCHEME}://reset-password`

/** Where the reset email sends people: the page above in the app, this site in a browser. */
export function passwordResetRedirectUrl(native: boolean, origin: string): string {
  return native ? PASSWORD_RESET_PAGE : `${origin.replace(/\/+$/, '')}/`
}

export interface PasswordResetParams {
  /** PKCE code: Supabase's default email template. */
  code: string | null
  /** One-time token: the recommended custom email template. */
  tokenHash: string | null
  /** Supabase's reason when the link has expired or was already used. */
  error: string | null
}

/**
 * Read a reset link. Supabase puts its error in the query or after `#`, and the
 * custom template passes `token_hash` with `type=recovery`.
 */
export function parsePasswordResetParams(url: string): PasswordResetParams {
  try {
    const parsed = new URL(url)
    const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''))
    const get = (key: string) => parsed.searchParams.get(key) ?? hash.get(key)
    const type = get('type')
    return {
      code: get('code'),
      tokenHash: type === 'recovery' ? get('token_hash') : null,
      error: get('error_description') ?? get('error_code') ?? get('error'),
    }
  } catch {
    return { code: null, tokenHash: null, error: null }
  }
}

/** True for a URL the app should treat as a password reset link. */
export function isPasswordResetUrl(url: string): boolean {
  return url.startsWith(MOBILE_RESET_REDIRECT)
}

/**
 * Digits in a reset code. Supabase's Email OTP Length, under Authentication →
 * Providers → Email, must match: the reset email shows the code as `{{ .Token }}`.
 */
export const RESET_CODE_LENGTH = 6

/** Keep only digits, up to the code's length: typing, paste and autofill all go through this. */
export function cleanResetCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, RESET_CODE_LENGTH)
}
