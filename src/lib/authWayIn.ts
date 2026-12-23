/**
 * What happens between tapping "Try it first", Apple or Google and the request
 * that signs someone in (#428): check the connection, put back an account
 * that is still saved on the phone, and only then start something new. The
 * email forms do the same when an account is saved (#452).
 */
import type { Session } from '@supabase/supabase-js'
import { unsentChangesText } from './endedAccount'

/** How long a tap waits for the connection check, and then for a saved account. */
export const WAY_IN_TIMEOUT_MS = 8000
/** How often the app looks again while a connection message shows. */
export const RECHECK_MS = 5000

/** Why a tap didn't get in, when the connection is the reason. */
export type WayInNotice = 'offline' | 'reconnecting'
export type WayInResult =
  | { status: 'ok' }
  /** `guest`: whose saved account is waiting. `canLeave`: it keeps failing to renew, so the person may give it up (#452). */
  | { status: WayInNotice; guest?: boolean; canLeave?: boolean }
  | { status: 'error'; message: string }

/** The words for each notice; `saving` is the "Save your account" sheet, `guest` whose saved account is waiting. */
export function wayInNoticeText(notice: WayInNotice | 'left', saving: boolean, guest = false): string {
  if (notice === 'left') return "You've left that account. Sign in or try Decanti."
  if (notice === 'reconnecting') {
    return guest
      ? "Your guest wines are still here. They'll open once we reconnect, which can take a minute."
      : "You're still signed in. Your cellar will open once we reconnect, which can take a minute."
  }
  return saving
    ? 'Saving your account needs a connection. Try again when you have signal.'
    : 'You need a connection to sign in or try Decanti. Try again when you have signal.'
}

/** The toast when an email form opened the account already saved on the phone instead (#452). */
export function stillSignedInText(guest: boolean): string {
  return guest
    ? 'Your guest wines are still here. To use another account, go to More, then Save your account.'
    : "You're still signed in. To use another account, sign out first."
}

/** What "Use another account" asks before it ends the saved account, and what that loses (#452). `unsent`: changes that never reached it. */
export function leaveAccountQuestion(guest: boolean, unsent = 0) {
  return guest
    ? {
        title: 'Leave your guest account?',
        message: "You won't be able to get back to it, or to anything saved only in it, including your wines.",
        confirmLabel: 'Leave guest account',
        destructive: true,
        focusCancel: true,
      }
    : {
        title: 'Use another account?',
        message: ["You'll be signed out on this phone. You can sign in to this account again later.", ...(unsent > 0 ? [unsentChangesText(unsent)] : [])].join(' '),
        confirmLabel: 'Sign out',
        focusCancel: true,
      }
}

/**
 * True when a connection check failed for any reason but this build's own
 * settings: no answer, a 5xx, a 429, or a page from something in between.
 */
export function isUnreachable(code: string | null): boolean {
  return code !== null && !['missing', 'placeholder', 'invalid_api_key'].includes(code)
}

export interface WayInDeps {
  /** Null when the server answered well, otherwise a code from verifySupabaseConnection. */
  check: () => Promise<string | null>
  /** The server refused this build's API key: the message to show. The next tap checks again. */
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
  /**
   * For the email forms: null when no account is saved, or the server says it is
   * dead, and the request may be sent. Otherwise what happened instead; 'ok' is
   * the saved account opening. Without one it checks nothing.
   */
  beforeEmail: () => Promise<WayInResult | null>
  /** Looks again while a notice shows. True when it no longer holds. Never starts anything new. */
  recheck: (notice: WayInNotice) => Promise<boolean>
  /** Only the connection check. */
  check: () => Promise<string | null>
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

  /** What stands in the way of something new, or null when nothing does. */
  async function heldBack(code: string | null, saved: boolean): Promise<WayInResult | null> {
    if (isUnreachable(code)) return { status: saved ? 'reconnecting' : 'offline' }
    if (code) return { status: 'error', message: deps.onRefused(code) }
    const outcome = saved ? await restore() : 'gone'
    if (outcome === 'gone') return null
    return { status: outcome === 'restored' ? 'ok' : 'reconnecting' }
  }

  async function run(start: () => Promise<WayInResult>, signedIn: boolean): Promise<WayInResult> {
    const code = await deps.check()
    // Read after the check: the account may have come back during it.
    const saved = !signedIn && (await deps.hasSavedSession())
    return (await heldBack(code, saved)) ?? start()
  }

  return {
    check: deps.check,
    enter(start, { signedIn }) {
      running ??= run(start, signedIn).finally(() => {
        running = null
      })
      return running
    },
    async beforeEmail() {
      return (await deps.hasSavedSession()) ? heldBack(await deps.check(), true) : null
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
