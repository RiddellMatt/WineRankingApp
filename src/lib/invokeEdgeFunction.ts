import { FunctionsFetchError } from '@supabase/supabase-js'
import { accountAway } from './accountAway'
import { getSupabase, hasSavedSession } from './supabase'

/**
 * Backstop for browsers that wait. iOS WKWebView aborts a response that sends
 * no bytes for about 60s, so scan functions have to finish well inside this.
 */
const DEFAULT_INVOKE_TIMEOUT_MS = 120_000

/** Invoke a Supabase Edge Function with a fresh session JWT (mobile-safe). */
export async function invokeEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown>,
  timeoutMs = DEFAULT_INVOKE_TIMEOUT_MS,
  /** Lets the person cancel; the scan functions skip charging a scan for an aborted request. */
  signal?: AbortSignal,
) {
  // A saved account that can't be reached is a connection problem, not a missing sign-in (#452).
  if (accountAway()) return { data: null, error: new FunctionsFetchError(new Error('No connection')) }
  const supabase = getSupabase()
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession()

  if (sessionError || !session?.access_token) {
    return {
      data: null,
      error: (await hasSavedSession()) ? new FunctionsFetchError(new Error('No connection')) : new Error('Sign in required.'),
    }
  }

  const expiresAtMs = (session.expires_at ?? 0) * 1000
  if (expiresAtMs > 0 && expiresAtMs < Date.now() + 60_000) {
    await supabase.auth.refreshSession()
  }

  const {
    data: { session: refreshed },
  } = await supabase.auth.getSession()
  const accessToken = refreshed?.access_token ?? session.access_token

  return supabase.functions.invoke<T>(functionName, {
    body,
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: timeoutMs,
    signal,
  })
}
