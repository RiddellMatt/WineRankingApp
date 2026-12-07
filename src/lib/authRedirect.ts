import { nativePlatform } from './platform'
import { ANDROID_AUTH_REDIRECT, MOBILE_AUTH_REDIRECT } from './mobileDeepLinks'

/** OAuth redirect target; must match Supabase Auth → URL Configuration. */
export function authRedirectUrl(): string {
  // iOS Safari follows com.northline.decanti:// directly. Android Custom Tabs do not.
  if (nativePlatform() === 'android') return ANDROID_AUTH_REDIRECT
  return MOBILE_AUTH_REDIRECT
}

/** Parse Supabase PKCE callback query params from a redirect URL (custom scheme or the Android return page). */
export function parseOAuthCallbackParams(url: string): {
  code: string | null
  flowId: string | null
  oauthError: string | null
} {
  try {
    const parsed = new URL(url)
    const oauthError =
      parsed.searchParams.get('error_description') ?? parsed.searchParams.get('error')
    return {
      code: parsed.searchParams.get('code'),
      flowId: parsed.searchParams.get('sb_flow_id'),
      oauthError,
    }
  } catch {
    return { code: null, flowId: null, oauthError: null }
  }
}
