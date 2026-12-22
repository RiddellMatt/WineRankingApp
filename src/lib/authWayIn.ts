/**
 * What happens between tapping "Try it first", Apple or Google and the request
 * that signs someone in (#428): check the connection, put back an account
 * that is still saved on the phone, and only then start something new.
 */
import type { Session } from '@supabase/supabase-js'

/** How long a tap waits for the connection check, and then for a saved account. */
export const WAY_IN_TIMEOUT_MS = 8000
/** How often the app looks again while a connection message shows. */
export const RECHECK_MS = 5000

/** Why a tap didn't get in, when the connection is the reason. */
export type WayInNotice = 'offline' | 'reconnecting'
export type WayInResult = { status: 'ok' } | { status: WayInNotice } | { status: 'error'; message: string }

/** The words for each notice; `saving` is the "Save your account" sheet. */
export function wayInNoticeText(notice: WayInNotice, saving: boolean): string {
  if (notice === 'reconnecting') return 'Reconnecting to your account. This can take a minute.'
  return saving
    ? 'Saving your account needs a connection. Try again when you have signal.'
    : 'You need a connection to sign in or try Decanti. Try again when you have signal.'
}

/** True when a connection check failed because the server can't be reached, not because it refused the app. */
export function isUnreachable(code: string | null): boolean {
  return code === 'network_error' || code === 'http_429' || /^http_5\d\d$/.test(code ?? '')
}

export interface WayInDeps {
  /** Null when the server answered well, otherwise a code from verifySupabaseConnection. */
  check: () => Promise<string | null>
  /** The server refused the app itself, such as a rejected API key: the message to show. */
  onRefused: (code: string) => string
  /** Whether a session is stored on the phone, even an expired one. */
  hasSavedSession: () => Promise<boolean>
  /** The stored session, refreshed first when it has expired. */
  getSession: () => Promise<{ data: { session: Session | null } }>
  onRestored: (session: Session) => void
  timeoutMs?: number
}

export interface WayIn {
  /**
   * Runs `start` once the connection and any saved account have been checked.
   * Taps while one is running share its result. `signedIn` skips the saved
   * account: a guest saving their account is already using it.
   */
  enter: (start: () => Promise<WayInResult>, options: { signedIn: boolean }) => Promise<WayInResult>
  /** Looks again while a notice shows. True when it no longer holds. Never starts anything new. */
  recheck: (notice: WayInNotice) => Promise<boolean>
}

export function createWayIn(deps: WayInDeps): WayIn {
  let running: Promise<WayInResult> | null = null

  /** 'gone' only when the session has left the phone, which auth-js does once the server calls it dead. */
  async function restore(): Promise<'restored' | 'waiting' | 'gone'> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), deps.timeoutMs ?? WAY_IN_TIMEOUT_MS)
    })
    // A refresh that outlives the wait still opens the app through onAuthStateChange.
    const result = await Promise.race([deps.getSession().catch(() => null), late])
    clearTimeout(timer)
    if (result?.data.session) {
      deps.onRestored(result.data.session)
      return 'restored'
    }
    return (await deps.hasSavedSession()) ? 'waiting' : 'gone'
  }

  async function run(start: () => Promise<WayInResult>, signedIn: boolean): Promise<WayInResult> {
    const code = await deps.check()
    // Read after the check: the account may have come back during it.
    const saved = !signedIn && (await deps.hasSavedSession())
    if (isUnreachable(code)) return { status: saved ? 'reconnecting' : 'offline' }
    if (code) return { status: 'error', message: deps.onRefused(code) }
    if (saved) {
      const outcome = await restore()
      if (outcome === 'restored') return { status: 'ok' }
      if (outcome === 'waiting') return { status: 'reconnecting' }
    }
    return start()
  }

  return {
    enter(start, { signedIn }) {
      running ??= run(start, signedIn).finally(() => {
        running = null
      })
      return running
    },
    async recheck(notice) {
      if (isUnreachable(await deps.check())) return false
      if (notice === 'offline') return true
      return (await restore()) !== 'waiting'
    },
  }
}

/**
 * Calls `recheck` when the phone comes back online, when the app returns to the
 * front, and every 5 seconds while it is in front, until one check succeeds
 * (then `onClear`) or the returned function is called.
 */
export function watchConnection(recheck: () => Promise<boolean>, onClear: () => void): () => void {
  let stopped = false
  // Checks may overlap: one stuck on a dead network doesn't hold up the next.
  const look = () => {
    if (stopped || document.visibilityState === 'hidden') return
    recheck().then(
      (clear) => {
        if (!clear || stopped) return
        stop()
        onClear()
      },
      () => {},
    )
  }
  const timer = setInterval(look, RECHECK_MS)
  window.addEventListener('online', look)
  document.addEventListener('visibilitychange', look)
  function stop() {
    stopped = true
    clearInterval(timer)
    window.removeEventListener('online', look)
    document.removeEventListener('visibilitychange', look)
  }
  return stop
}

/**
 * auth-js deletes the saved session when a refresh is refused for any reason
 * but a 5xx, so "too many requests" or a proxy's error page would sign someone
 * out for good. Those say nothing about the session: report them as the server
 * being unavailable, which auth-js retries and keeps the session for.
 */
export function createSessionKeepingFetch(baseFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await baseFetch(input, init)
    if (response.ok || response.status >= 500) return response
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.includes('/auth/v1/token?grant_type=refresh_token')) return response
    const refusal = response.status !== 429 && (await response.clone().json().then(() => true, () => false))
    return refusal ? response : new Response('{"message":"Service unavailable"}', { status: 503, headers: { 'content-type': 'application/json' } })
  }
}
