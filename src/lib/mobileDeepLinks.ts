import { APP_SCHEME } from '../brand'

export const MOBILE_APP_SCHEME = APP_SCHEME
export const MOBILE_AUTH_REDIRECT = `${MOBILE_APP_SCHEME}://login-callback`
/**
 * Android Chrome Custom Tabs ignore the custom-scheme hop from Supabase and stay
 * on the auth callback. This page turns that https return into an app intent.
 */
export const ANDROID_AUTH_REDIRECT = 'https://decantiwine.com/login-callback.html'
export const MOBILE_ACCOUNT_REDIRECT = `${MOBILE_APP_SCHEME}://account`

export type MobileDeepLinkKind =
  | 'auth'
  | 'account'
  | 'friends'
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
  if (url.startsWith(`${MOBILE_APP_SCHEME}://`)) return 'unknown'
  return 'unknown'
}

export const ACCOUNT_EVENT = 'decanti:account'
export const FRIENDS_PUSH_EVENT = 'decanti:friends-push'

export function emitMobileDeepLinkEvent(kind: MobileDeepLinkKind, url?: string): void {
  if (kind === 'account') {
    window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT))
  } else if (kind === 'friends') {
    const tab = url ? parseFriendsDeepLink(url) : 'feed'
    window.dispatchEvent(new CustomEvent(FRIENDS_PUSH_EVENT, { detail: { tab: tab ?? 'feed' } }))
  }
}
