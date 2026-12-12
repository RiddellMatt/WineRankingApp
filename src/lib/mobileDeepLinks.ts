import { APP_SCHEME } from '../brand'

export const MOBILE_APP_SCHEME = APP_SCHEME
export const MOBILE_AUTH_REDIRECT = `${MOBILE_APP_SCHEME}://login-callback`
/**
 * Android Chrome Custom Tabs ignore the custom-scheme hop from Supabase and stay
 * on the auth callback. This page turns that https return into an app intent.
 */
export const ANDROID_AUTH_REDIRECT = 'https://decantiwine.com/login-callback.html'
export const MOBILE_ACCOUNT_REDIRECT = `${MOBILE_APP_SCHEME}://account`
/** Opens the Add tab, ready to scan a wine list (the Friday dinner push). */
export const MOBILE_SCAN_LINK = `${MOBILE_APP_SCHEME}://scan`

export type MobileDeepLinkKind =
  | 'auth'
  | 'account'
  | 'friends'
  | 'scan'
  | 'unknown'

const FRIENDS_PREFIX = `${MOBILE_APP_SCHEME}://friends`

/** Push notification deep link → Social tab. */
export function parseFriendsDeepLink(url: string): 'feed' | 'manage' | null {
  if (!url.startsWith(FRIENDS_PREFIX)) return null
  try {
    const parsed = new URL(url)
    return parsed.searchParams.get('tab') === 'manage' ? 'manage' : 'feed'
  } catch {
    return 'feed'
  }
}

export function parseMobileDeepLink(url: string): MobileDeepLinkKind {
  if (url.startsWith(MOBILE_AUTH_REDIRECT)) return 'auth'
  if (url.startsWith(MOBILE_ACCOUNT_REDIRECT)) return 'account'
  if (url.startsWith(FRIENDS_PREFIX)) return 'friends'
  if (url.startsWith(MOBILE_SCAN_LINK)) return 'scan'
  if (url.startsWith(`${MOBILE_APP_SCHEME}://`)) return 'unknown'
  return 'unknown'
}

export const ACCOUNT_EVENT = 'decanti:account'
export const FRIENDS_PUSH_EVENT = 'decanti:friends-push'
export const SCAN_EVENT = 'decanti:scan'

export function emitMobileDeepLinkEvent(kind: MobileDeepLinkKind, url?: string): void {
  if (kind === 'account') {
    window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT))
  } else if (kind === 'scan') {
    requestScan()
  } else if (kind === 'friends') {
    const tab = url ? parseFriendsDeepLink(url) : 'feed'
    window.dispatchEvent(new CustomEvent(FRIENDS_PUSH_EVENT, { detail: { tab: tab ?? 'feed' } }))
  }
}

let scanPending = false

/**
 * Open the Add tab to scan (the Friday push, the Siri shortcut). Kept until the
 * app shell takes it, so a link that cold-starts the app isn't lost.
 */
export function requestScan(): void {
  scanPending = true
  window.dispatchEvent(new CustomEvent(SCAN_EVENT))
}

export function takePendingScan(): boolean {
  const pending = scanPending
  scanPending = false
  return pending
}
