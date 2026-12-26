import { Capacitor, registerPlugin } from '@capacitor/core'
import { startNativeOAuth } from './mobileOAuth'
import { nativePlatform } from './platform'
import { getSupabase } from './supabase'
import { PROFILE_CHANGED_EVENT, updateDisplayName } from './profileDb'
import { friendlyAuthError } from './supabaseConfig'

/**
 * Native Sign in with Apple on iOS: Apple's own sheet (Face ID, no web page),
 * then Supabase signs in with the identity token. The plugin lives in
 * ios/App/App/DecantiBridgeViewController.swift. Android and older builds
 * without the plugin keep the browser flow in mobileOAuth.ts.
 */

interface AppleAuthorization {
  identityToken: string
  givenName: string
  familyName: string
}

interface DecantiAppleSignInPlugin {
  authorize(options: { nonce: string }): Promise<AppleAuthorization>
  /** The same sheet for someone deleting their account: only the code to revoke Decanti's access. */
  authorize(options: { nonce: string; forDeletion: true }): Promise<{ authorizationCode: string }>
}

const PLUGIN_NAME = 'DecantiAppleSignIn'
const AppleSignIn = registerPlugin<DecantiAppleSignInPlugin>(PLUGIN_NAME)

/** Shown nowhere: a cancelled sheet just returns to the sign-in screen. */
export const APPLE_SIGN_IN_CANCELLED = 'apple-sign-in-cancelled'

export function hasNativeAppleSignIn(): boolean {
  return nativePlatform() === 'ios' && Capacitor.isPluginAvailable(PLUGIN_NAME)
}

/** A random nonce: Apple gets its SHA-256, Supabase gets the raw value to compare. */
export function createRawNonce(bytes = 32): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function appleFullName(givenName?: string, familyName?: string): string {
  return [givenName, familyName]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ')
}

/**
 * True for names the server fills in when it has nothing better: the guest
 * placeholder, or the part of the email before the @.
 */
export function isPlaceholderDisplayName(displayName: string, email: string): boolean {
  const name = displayName.trim()
  if (!name || name === 'Wine lover') return true
  const local = email.split('@')[0]?.trim() ?? ''
  return local !== '' && name.toLowerCase() === local.toLowerCase()
}

/** Supabase's answer when the token's audience (the bundle ID) isn't an allowed client ID. */
export function isAudienceRejection(message: string): boolean {
  return /audience|\baud\b/i.test(message)
}

/**
 * Apple's sheet for someone deleting their account (#615). Resolves with the
 * one-time code the server needs to take Decanti off their Apple Account, or
 * null when the sheet was closed or failed.
 */
export async function confirmDeletionWithApple(): Promise<string | null> {
  try {
    const { authorizationCode } = await AppleSignIn.authorize({ nonce: await sha256Hex(createRawNonce()), forDeletion: true })
    return authorizationCode || null
  } catch (err) {
    console.warn('Apple did not confirm the deletion:', errorCode(err) ?? 'unknown')
    return null
  }
}

function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : undefined
}

/**
 * Apple sends the person's name only the first time they sign in to the app,
 * and never inside the token, so it is saved here when the profile still has
 * a placeholder name. Failing to save it never fails the sign-in.
 */
async function saveAppleName(fullName: string): Promise<void> {
  if (fullName.length < 2) return
  const supabase = getSupabase()
  try {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { data: profile } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle()
    const current = (profile as { display_name?: string } | null)?.display_name ?? ''
    if (isPlaceholderDisplayName(current, user.email ?? '')) {
      await updateDisplayName(fullName)
      // The app loaded the profile when the session arrived, before the name.
      window.dispatchEvent(new CustomEvent(PROFILE_CHANGED_EVENT))
    }
    await supabase.auth.updateUser({ data: { full_name: fullName } })
  } catch (err) {
    console.warn('Could not save the name from Apple:', err)
  }
}

/**
 * Signs in (or, with link, saves a guest account) with Apple's native sheet.
 * Returns null on success, APPLE_SIGN_IN_CANCELLED when the sheet was closed,
 * or a message for the person.
 */
export async function signInWithAppleNative(opts: { link?: boolean } = {}): Promise<string | null> {
  const rawNonce = createRawNonce()
  let authorization: AppleAuthorization
  try {
    authorization = await AppleSignIn.authorize({ nonce: await sha256Hex(rawNonce) })
  } catch (err) {
    if (errorCode(err) === 'CANCELED') return APPLE_SIGN_IN_CANCELLED
    console.error('Sign in with Apple failed:', err)
    return 'Sign in with Apple didn’t finish. Try again.'
  }

  const credentials = { provider: 'apple' as const, token: authorization.identityToken, nonce: rawNonce }
  const auth = getSupabase().auth
  // Linking adds Apple to the signed-in guest, keeping the same user id.
  const { error } = opts.link ? await auth.linkIdentity(credentials) : await auth.signInWithIdToken(credentials)
  if (error) {
    console.error('Supabase Apple token sign-in failed:', error.message)
    // Supabase accepts the app's token only once the bundle ID is one of the
    // Apple provider's client IDs (mobile/APPLE_SIGN_IN.md). Until then, use
    // the browser flow rather than leave people stuck.
    if (isAudienceRejection(error.message)) return startNativeOAuth('apple', opts)
    return friendlyAuthError(error.message)
  }

  await saveAppleName(appleFullName(authorization.givenName, authorization.familyName))
  return null
}
