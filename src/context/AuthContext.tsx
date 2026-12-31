import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Provider, Session, User } from '@supabase/supabase-js'
import { syncRevenueCatUser } from '../lib/revenueCat'
import { identifyUser, resetAnalyticsUser, track } from '../lib/analytics'
import { syncAiScanConsent } from '../lib/aiScanConsentSync'
import { syncAnalyticsOptOut } from '../lib/analyticsOptOutSync'
import { startNativeOAuth } from '../lib/mobileOAuth'
import { hasNativeAppleSignIn, signInWithAppleNative } from '../lib/appleSignIn'
import { isNativeApp } from '../lib/platform'
import {
  accountAnswers,
  endSession,
  getSavedAccount,
  getSupabase,
  hasSavedSession,
  heardFromServer,
  isSupabaseConfigured,
  renewalFailed,
  renewOnceMore,
  reopenSavedAccount,
  savedAccountWontRenew,
  tokenHolds,
  wasSignedOut,
  whenAccountAnswers,
  whoDied,
} from '../lib/supabase'
import {
  createWayIn,
  leaveAccountQuestion,
  stillSignedInText,
  wayInNoticeText,
  WAY_IN_TIMEOUT_MS,
  watchConnection,
  type WayInNotice,
  type WayInResult,
} from '../lib/authWayIn'
import { askConfirm, dismissToast, LONG_TOAST_MS, showError, showToast } from '../lib/feedback'
import { loadEmailCode, sameAddress, saveEmailCode, secondsToWait, type EmailCode, type EmailCodeFlow } from '../lib/emailCode'
import { forgetFriendRequestAddresses } from '../lib/friendRequestAddresses'
import { clearGuestCarryOver } from '../lib/guestCarryOver'
import { NEEDS_CONNECTION, setAccountAway, type Away } from '../lib/accountAway'
import { endedAccountText, forgetEndedAccount, loadEndedAccount, noteEndedAccount } from '../lib/endedAccount'
import { loadOutbox } from '../lib/cellarSync'
import type { SavedAccount } from '../lib/savedSession'
import { STORAGE_PREFIX } from '../brand'
import { getDeviceId, loadRememberedReferralCode } from '../lib/referrals'
import { passwordResetRedirectUrl } from '../lib/passwordReset'
import {
  completePasswordResetFromUrl,
  notePasswordRecovery,
  PASSWORD_RECOVERY_EVENT,
  RESET_LINK_ERROR_EVENT,
  takePendingRecovery,
  takePendingResetLinkError,
} from '../lib/passwordRecovery'
import {
  COULD_NOT_REACH,
  EMAIL_NOT_CONFIRMED,
  friendlyAuthError,
  friendlyEmailAuthError,
  friendlyEmailCodeError,
  friendlyGuestError,
  friendlyPasswordResetError,
  friendlyResetCodeError,
  friendlySupabaseConfigError,
  getSupabaseEnv,
  GUEST_FAILED,
  isSamePassword,
  looksLikePlaceholderConfig,
  RESET_CODE_FAILED,
  verifySupabaseConnection,
} from '../lib/supabaseConfig'

interface AuthState {
  configured: boolean
  loading: boolean
  session: Session | null
  /** Who is using the app. While `away`, only the id, guest flag, email and display name can be relied on. */
  user: User | null
  /**
   * The account can't be reached: its saved session hasn't been confirmed or
   * renewed. The app shows its saved wines and sends nothing for it (#452).
   */
  away: Away | null
  /** Tries to reach the account now, instead of at the next check. */
  retryAccount: () => Promise<void>
  /** The server ended the session. The app stays open until `leaveEndedAccount`, so nothing being typed is lost. */
  accountEnded: boolean
  leaveEndedAccount: () => void
  /** For the welcome screen: why the account that was open here isn't any more. */
  endedNotice: string | null
  offlineMode: boolean
  signUp: (
    email: string,
    password: string,
    displayName?: string,
    referralCode?: string,
  ) => Promise<WayInResult & { needsConfirmation: boolean }>
  /**
   * This, `signUp`, `sendPasswordReset` and `verifyResetCode` send nothing while an
   * account is saved on this phone but not open: they put that one back first (#452).
   */
  signIn: (email: string, password: string) => Promise<WayInResult>
  signInWithOAuth: (provider: Provider) => Promise<WayInResult>
  /** True for a guest (Supabase anonymous user) who has not saved the account yet. */
  isGuest: boolean
  /** Start a guest account so the app opens without a sign-up form. */
  continueAsGuest: () => Promise<WayInResult>
  /** Save a guest account with Apple or Google. Keeps the same user id and data. */
  saveGuestWithOAuth: (provider: Provider) => Promise<WayInResult>
  /** While a connection notice shows: true once it no longer holds. Never signs in or creates an account. */
  recheckConnection: (notice: WayInNotice) => Promise<boolean>
  /** Whether the server answers but the saved account keeps failing to renew, so the person may give it up. */
  canLeave: boolean
  /**
   * Asks, tries once more to put the saved account back, then ends it. Resolves
   * true once nothing is saved. `onAnswer` runs when the person said yes.
   */
  leaveSavedAccount: (onAnswer?: () => void) => Promise<boolean>
  /** Save a guest account with an email and password. */
  saveGuestWithEmail: (email: string, password: string, displayName?: string) => Promise<SignUpResult>
  /** `notice`: something the welcome screen says once, after the account was deleted. */
  /** `accountDeleted`: the account is gone, so a saved session that won't come off the phone doesn't stop this. */
  signOut: (notice?: string, accountDeleted?: boolean) => Promise<void>
  exitOffline: () => void
  configError: string | null
  /**
   * The emailed code this person still has to enter (#931): signed out, for the account they are making; as a
   * guest, for the address they are saving it with. Always null while "Confirm email" is off in Supabase.
   */
  emailCode: EmailCode | null
  /** When a code was last sent to this address, or null when this phone doesn't know of one. */
  emailCodeSentAt: (flow: EmailCodeFlow, email: string) => number | null
  sendEmailCode: (flow: EmailCodeFlow, email: string) => Promise<WayInResult>
  /** The right code signs in, or saves the guest's account. */
  verifyEmailCode: (flow: EmailCodeFlow, email: string, code: string) => Promise<WayInResult>
  /** The code screen opened, so it comes back after a restart, or the person left it. */
  setEmailCodeOpen: (open: boolean) => void
  /** Email a link, and a code, to choose a new password. */
  sendPasswordReset: (email: string) => Promise<WayInResult>
  /** Sign in with the code from the reset email; the new-password screen follows. */
  verifyResetCode: (email: string, code: string) => Promise<WayInResult>
  /** Signed in from a reset link: choose a new password before the app opens. */
  passwordRecovery: boolean
  /** A reset link that failed, in plain words, for the sign-in screen. */
  resetLinkError: string | null
  clearResetLinkError: () => void
  updatePassword: (password: string) => Promise<string | null>
  finishPasswordRecovery: () => void
}

/**
 * After sign-up: an error in plain words, or whether the person must enter the
 * code from an email first. When "Confirm email" is off in Supabase, sign-up
 * signs them straight in and there is no email to wait for.
 */
export type SignUpResult = { error: string | null; needsConfirmation: boolean }

const AuthContext = createContext<AuthState | null>(null)

/** How long the app waits for the saved account before opening it from the phone. */
const OPEN_ANYWAY_MS = 2500
/** How long a renewal may take after that before the app says the account can't be reached. */
const STILL_CONNECTING_MS = 6000
/** How often an open session is checked for having run out. */
const EXPIRY_CHECK_MS = 5000

/** What the saved session says about someone, which decides only whose wines to show. */
function savedUser(account: Omit<SavedAccount, 'token'> & { id: string }): User {
  return {
    id: account.id,
    email: account.email,
    is_anonymous: account.guest,
    user_metadata: account.displayName ? { display_name: account.displayName } : {},
    app_metadata: {},
    aud: 'authenticated',
    created_at: '',
  }
}

/** The connection check's code, or null as soon as either the check passes or the account answers. */
function eitherAnswers(connection: Promise<string | null>, account: Promise<boolean>): Promise<string | null> {
  return new Promise((resolve) => {
    void account.then((answered) => answered && resolve(null))
    void connection.then(async (code) => resolve(code === null || (await account) ? null : code))
  })
}

/** When Supabase asks to confirm a guest's address, it waits in new_email. */
const waitsForCode = (user: User | null): boolean => Boolean(user?.new_email) && !user?.email

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

const OFFLINE_KEY = `${STORAGE_PREFIX}.offline-mode`

function forgetOfflineChoice(): void {
  try {
    localStorage.removeItem(OFFLINE_KEY)
  } catch {
    // Private mode or a blocked storage API.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured
  const [loading, setLoading] = useState(configured)
  const [session, setSession] = useState<Session | null>(null)
  const [offlineMode, setOfflineMode] = useState(() => {
    forgetOfflineChoice()
    return false
  })
  const [passwordRecovery, setPasswordRecovery] = useState(takePendingRecovery)
  const [resetLinkError, setResetLinkError] = useState(takePendingResetLinkError)
  const [configError, setConfigError] = useState<string | null>(() => {
    const { url, anonKey } = getSupabaseEnv()
    if (!url || !anonKey) return friendlySupabaseConfigError('missing')
    if (looksLikePlaceholderConfig(url, anonKey)) {
      return friendlySupabaseConfigError('placeholder')
    }
    return null
  })

  // A ref for the tap that ran the check, state for the screen.
  const [canLeave, setCanLeave] = useState(false)
  const mayLeave = useRef(false)
  const checks = useRef({ begun: 0, heard: 0 })
  /** Whose saved account an email form is waiting for, to say why it opened instead. */
  const heldFor = useRef<string | null>(null)
  const openSession = useRef<Session | null>(null)

  // The emailed code (#931). The ref is for code that runs between renders.
  const [savedCode, setSavedCode] = useState(loadEmailCode)
  const waitingCode = useRef(savedCode)
  /** The last code sent, also once its screen was left: it still works. */
  const lastCode = useRef(savedCode)
  /** What was typed with it. In memory only: the password is set again once the code is in. */
  const typed = useRef<{ email: string; password: string; name?: string } | null>(null)
  /** A code the server may have taken without its answer getting here. */
  const unansweredCode = useRef<string | null>(null)

  function keepCode(next: EmailCode | null) {
    waitingCode.current = next
    saveEmailCode(next)
    setSavedCode(next)
  }

  /** An account is open: any code but this guest's own has nothing left to do. */
  function dropCodeOfOthers(user: User) {
    const code = waitingCode.current
    if (code && !(code.flow === 'guest_save' && user.is_anonymous && code.userId === user.id)) keepCode(null)
  }

  // The account opened from the phone because the server couldn't be asked (#452).
  const [held, setHeld] = useState<User | null>(null)
  const [away, setAway] = useState<Away | null>(null)
  const [accountEnded, setAccountEnded] = useState(false)
  const [endedNotice, setEndedNotice] = useState(() => {
    const ended = loadEndedAccount()
    return ended && endedAccountText(ended)
  })
  /** The same, for code that runs between renders. */
  const now = useRef<{
    user: User | null
    away: Away | null
    /** The server has answered since the app started, the check or anything for the account, whatever another check says later. */
    reached: boolean
    launched: SavedAccount | null
    staleToken: string | null
  }>({
    user: null,
    away: null,
    reached: false,
    launched: null,
    staleToken: null,
  })

  function changeAway(next: Away | null) {
    now.current.away = next
    setAccountAway(next)
    setAway(next)
  }

  /** A session to use. One that was already here when the account went away says nothing new, unless `confirmed`. */
  function open(next: Session, confirmed = false) {
    now.current.user = next.user
    dropCodeOfOthers(next.user)
    setSession(next)
    setHeld(null)
    setAccountEnded(false)
    forgetEndedAccount()
    setEndedNotice(null)
    if (now.current.away && tokenHolds(next.access_token) && (confirmed || next.access_token !== now.current.staleToken)) {
      now.current.reached = true
      changeAway(null)
    }
  }

  /** Nobody is using the app any more. */
  function close() {
    now.current.user = null
    now.current.launched = null
    // Only that guest could finish it. A sign-up's code waits for nobody's session.
    if (waitingCode.current?.flow === 'guest_save') keepCode(null)
    typed.current = null
    setSession(null)
    setHeld(null)
    setAccountEnded(false)
    changeAway(null)
  }

  /** The open session, while its token can be used. */
  function usableSession(): Session | null {
    const { current } = openSession
    return current && now.current.user && tokenHolds(current.access_token) ? current : null
  }

  /**
   * The server can't be asked about the open account, or the one saved on the
   * phone: show what the phone has. `why`: only slow so far, or known to be out of reach.
   */
  async function goAway(why: 'connecting' | 'unreachable' = 'unreachable') {
    const account = now.current.user ? null : await getSavedAccount().catch(() => null)
    if (!now.current.user) {
      if (!account?.id) return false
      now.current.user = savedUser({ ...account, id: account.id })
      setHeld(now.current.user)
    }
    now.current.staleToken = openSession.current?.access_token ?? account?.token ?? null
    changeAway(isOffline() ? 'offline' : why === 'connecting' && !renewalFailed() ? 'connecting' : 'unreachable')
    setLoading(false)
    return true
  }

  /** The server ended this account's session, not the person. */
  function accountDied(account: Omit<SavedAccount, 'token'> & { id: string }) {
    setEndedNotice(endedAccountText(noteEndedAccount(account)))
    if (!now.current.user) {
      close()
      return
    }
    // Something may be open or half typed: the app closes it when the person is done.
    now.current.user = savedUser(account)
    setHeld(now.current.user)
    setSession(null)
    changeAway(isOffline() ? 'offline' : 'unreachable')
    setAccountEnded(true)
  }

  function leaveEndedAccount() {
    const user = now.current.user
    dismissToast()
    // Again, for what was saved since.
    if (user) setEndedNotice(endedAccountText(noteEndedAccount({ id: user.id, guest: Boolean(user.is_anonymous) })))
    close()
  }

  function allowLeaving(allowed: boolean) {
    mayLeave.current = allowed
    setCanLeave(allowed)
  }

  const [wayIn] = useState(() =>
    createWayIn({
      check: async () => {
        const { url, anonKey } = getSupabaseEnv()
        const turn = ++checks.current.begun
        const connection = verifySupabaseConnection(url ?? '', anonKey ?? '', WAY_IN_TIMEOUT_MS)
        // An account that answers can be used, however slow or broken the check is.
        const session = now.current.away ? usableSession() : null
        const code = session ? await eitherAnswers(connection, accountAnswers(session, WAY_IN_TIMEOUT_MS)) : await connection
        // The key was refused at launch, but isn't now.
        if (code !== 'invalid_api_key') setConfigError(null)
        // Checks can overlap: an old one ending late says nothing new.
        if (turn > checks.current.heard) {
          checks.current.heard = turn
          heardFromServer(code === null)
          if (code === null) now.current.reached = true
          allowLeaving(code === null && savedAccountWontRenew())
          // The renewal is still on its way: nothing to say yet, whatever the check found.
          const slow = now.current.away === 'connecting' && !renewalFailed()
          if (now.current.away && !slow) changeAway(isOffline() ? 'offline' : 'unreachable')
        }
        return code
      },
      onRefused: (code) => friendlySupabaseConfigError(code) ?? GUEST_FAILED,
      hasSavedSession,
      getSession: reopenSavedAccount,
      onRestored: (next) => open(next, true),
    }),
  )

  useEffect(() => {
    if (!configured) {
      setLoading(false)
      return
    }

    const { url, anonKey } = getSupabaseEnv()
    if (!url || !anonKey) return

    let cancelled = false
    now.current.reached = false
    /** Looked at before auth-js can remove it. */
    const saved = getSavedAccount().catch(() => null).then((account) => {
      now.current.launched = account
      return account
    })
    /** The launch has its answer without a session: open the saved account anyway, or the welcome screen. */
    const settle = async () => {
      await saved
      if (cancelled || (now.current.user && !now.current.away)) return
      if (await goAway()) return
      if (cancelled || now.current.user) return
      const dead = whoDied()
      if (dead?.id) accountDied({ ...dead, id: dead.id })
      setLoading(false)
    }
    void saved.then((account) => {
      if (!cancelled && account?.id && isOffline()) void goAway()
    })
    const late = setTimeout(() => {
      // Nobody has answered for the saved account. Without one, wait on, as ever.
      void saved.then((account) => {
        // A token that still holds can be used meanwhile: a slow check says nothing about the account.
        if (!cancelled && account?.id && !now.current.away && !(now.current.reached && now.current.user) && !usableSession()) void goAway('connecting')
      })
    }, OPEN_ANYWAY_MS)
    void verifySupabaseConnection(url, anonKey).then(async (code: string | null) => {
      if (cancelled) return
      setConfigError(friendlySupabaseConfigError(code))
      if (!code) now.current.reached = true
      if (!code || (now.current.reached && now.current.user)) return
      const open = isOffline() ? null : usableSession()
      if (open && ((await accountAnswers(open, WAY_IN_TIMEOUT_MS)) || cancelled || now.current.reached)) return
      // No connection: stop waiting for the saved session. It can still arrive later.
      // A renewal still on its way may get through where the check didn't.
      if ((await saved)?.id && !cancelled && !now.current.away) await goAway('connecting')
      else await settle()
    })

    const supabase = getSupabase()

    void (async () => {
      const { data } = await supabase.auth.getSession()
      if (cancelled) return
      let nextSession = data.session
      // A persisted session may already be expired. PGRST303 on the first query is retried separately.
      if (nextSession) {
        const { data: refreshed, error } = await supabase.auth.refreshSession()
        if (!cancelled && !error && refreshed.session) {
          nextSession = refreshed.session
        }
      }
      // Signed out while this was loading.
      if (cancelled || wasSignedOut(nextSession)) return
      // Finding nothing can take half a minute. Someone who left the saved account
      // meanwhile may have opened another one.
      if (!nextSession) {
        await settle()
        return
      }
      if (now.current.user && now.current.user.id !== nextSession.user.id) return
      open(nextSession)
      setLoading(false)
    })()

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // A refresh that finished during a sign-out must not open the app again.
      if (cancelled || wasSignedOut(next)) return
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
      if (next) {
        open(next)
        setOfflineMode(false)
        localStorage.removeItem(OFFLINE_KEY)
        setLoading(false)
        return
      }
      // The first event is the launch's answer too, and can be as late.
      if (event === 'INITIAL_SESSION') {
        void settle()
        return
      }
      // Not the person's own sign-out: that one has already closed the account.
      const user = now.current.user
      const gone = user ? { id: user.id, guest: Boolean(user.is_anonymous), email: user.email } : now.current.launched
      if (gone?.id) accountDied({ ...gone, id: gone.id })
      setLoading(false)
    })

    return () => {
      cancelled = true
      clearTimeout(late)
      sub.subscription.unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured])

  useEffect(() => {
    if (configError && !configured) setLoading(false)
  }, [configError, configured])

  // Left open until its token ran out without a renewal: nothing more may be sent (#452).
  const accessToken = session?.access_token
  useEffect(() => {
    if (!accessToken || away) return
    let grace: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (tokenHolds(accessToken)) return
      if (isOffline()) void goAway()
      // Back in the app after an hour, a renewal needs a moment.
      else if (document.visibilityState !== 'hidden') grace ??= setTimeout(() => void goAway('connecting'), OPEN_ANYWAY_MS)
    }
    look()
    const timer = setInterval(look, EXPIRY_CHECK_MS)
    const events = ['offline', 'online'] as const
    for (const event of events) window.addEventListener(event, look)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      clearTimeout(grace)
      for (const event of events) window.removeEventListener(event, look)
      document.removeEventListener('visibilitychange', look)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, away])

  // Any request that gets through for the account means it can be used.
  useEffect(
    () => whenAccountAnswers((token) => {
      now.current.reached = true
      if (now.current.away && !isOffline() && usableSession()?.access_token === token) changeAway(null)
    }),
    [],
  )

  useEffect(() => {
    if (away !== 'connecting') return
    const say = () => changeAway(isOffline() ? 'offline' : 'unreachable')
    const timer = setTimeout(say, STILL_CONNECTING_MS)
    const failed = setInterval(() => {
      if (renewalFailed() || isOffline()) say()
    }, 100)
    return () => {
      clearTimeout(timer)
      clearInterval(failed)
    }
  }, [away])

  // Until the account is back: at once when the phone is online again, and every few seconds while the app is in front.
  const isAway = away !== null && !accountEnded
  useEffect(
    () => (isAway ? watchConnection(async () => (await wayIn.recheck('reconnecting')) && now.current.away === null, () => {}) : undefined),
    [isAway, wayIn],
  )

  // Reset links: the app hears about them from initNativeShell; a browser reads its own address.
  useEffect(() => {
    function onRecovery() {
      takePendingRecovery()
      setPasswordRecovery(true)
      setResetLinkError(null)
    }
    function onLinkError() {
      setResetLinkError(takePendingResetLinkError())
    }
    window.addEventListener(PASSWORD_RECOVERY_EVENT, onRecovery)
    window.addEventListener(RESET_LINK_ERROR_EVENT, onLinkError)
    if (configured && !isNativeApp()) {
      void completePasswordResetFromUrl(window.location.href, false)
    }
    return () => {
      window.removeEventListener(PASSWORD_RECOVERY_EVENT, onRecovery)
      window.removeEventListener(RESET_LINK_ERROR_EVENT, onLinkError)
    }
  }, [configured])

  // No signal: the server is out of reach, without waiting for a check to say so.
  useEffect(() => {
    const onOffline = () => {
      heardFromServer(false)
      allowLeaving(false)
      if (now.current.away) changeAway('offline')
    }
    window.addEventListener('offline', onOffline)
    return () => window.removeEventListener('offline', onOffline)
  }, [])

  useEffect(() => {
    openSession.current = session
    sayWhoOpened(passwordRecovery)
  }, [session, passwordRecovery])

  const heldId = held?.id
  useEffect(() => {
    const userId = session?.user?.id ?? null
    // Still theirs, but nothing to tell the store until the server confirms it.
    if (!userId && heldId) return
    void syncRevenueCatUser(userId).catch((err) => {
      console.warn('RevenueCat user sync failed:', err)
    })
  }, [session?.user?.id, heldId])

  useEffect(() => {
    const user = session?.user
    if (!user || away) return
    identifyUser(user.id, {
      method: (user.app_metadata?.provider as string | undefined) ?? 'email',
      // Email sign-ups carry the code in metadata; Google and Apple keep it on the device.
      referred: Boolean(user.user_metadata?.referral_code || loadRememberedReferralCode()),
      // Only used on the device to tag test accounts (#397); not sent.
      email: user.email,
      claimSignup: claimSignupEvent,
    })
    syncAnalyticsOptOut(user)
  }, [session?.user, away])

  // A choice the account didn't take is sent again at launch, when the account is back and on reconnecting.
  useEffect(() => {
    const user = session?.user
    if (!user || away) return
    const sync = () => syncAiScanConsent(user)
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [session?.user, away])

  /** Whether the open account can be used now, after one more look if it couldn't. */
  async function reach(): Promise<boolean> {
    if (now.current.away) await wayIn.recheck('reconnecting').catch(() => false)
    return now.current.away === null
  }

  async function retryAccount(): Promise<void> {
    await reach()
  }

  /** Once: the saved account opened, not the one typed into the email form. */
  function sayWhoOpened(recovering: boolean): void {
    const user = openSession.current?.user
    if (!user || !heldFor.current) return
    const expected = heldFor.current === user.id && !recovering
    heldFor.current = null
    if (expected) showToast(stillSignedInText(Boolean(user.is_anonymous)), 'info', LONG_TOAST_MS)
  }

  /** Adds whose saved account is waiting, and whether the person may give it up. */
  async function describeWait(result: WayInResult): Promise<WayInResult> {
    if (result.status !== 'reconnecting') return result
    return { ...result, guest: Boolean((await getSavedAccount().catch(() => null))?.guest), canLeave: mayLeave.current }
  }

  /**
   * Every email request that could replace a saved account: puts that account
   * back first, and sends nothing unless there is none or it is dead (#452).
   */
  async function byEmail(send: () => Promise<WayInResult>): Promise<WayInResult> {
    // A guest saving their account is already using it.
    if (now.current.user) return (await reach()) ? send() : { status: 'offline' }
    let held: WayInResult | null
    try {
      heldFor.current = (await getSavedAccount())?.id ?? null
      held = await wayIn.beforeEmail()
    } catch (err) {
      console.error('Reading the saved account failed:', err)
      return { status: 'error', message: GUEST_FAILED }
    }
    if (held) {
      // It may have opened by itself just before this began.
      sayWhoOpened(false)
      return describeWait(held)
    }
    heldFor.current = null
    return send()
  }

  async function signUp(
    email: string,
    password: string,
    displayName?: string,
    referralCode?: string,
  ): Promise<WayInResult & { needsConfirmation: boolean }> {
    const trimmedName = displayName?.trim()
    const code = (referralCode || loadRememberedReferralCode()).trim()
    const data: Record<string, string> = { device_id: getDeviceId() }
    if (trimmedName) data.display_name = trimmedName
    if (code) data.referral_code = code
    let needsConfirmation = false
    const result = await byEmail(async () => {
      typed.current = { email, password }
      // Back from "Use a different email" with the same one: the code on its way still works, and another is refused for a minute.
      if (backToLastCode('signup', email)) {
        needsConfirmation = true
        return { status: 'ok' }
      }
      const { data: created, error } = await getSupabase().auth.signUp({
        email,
        password,
        options: { data },
      })
      if (error) return { status: 'error', message: friendlyEmailAuthError(error.message) }
      // A session means the account is ready and the person is signed in.
      needsConfirmation = !created.session
      if (needsConfirmation) noteCodeSent('signup', email)
      else typed.current = null
      return { status: 'ok' }
    })
    return { ...result, needsConfirmation }
  }

  function signIn(email: string, password: string): Promise<WayInResult> {
    return byEmail(async () => {
      const { error } = await getSupabase().auth.signInWithPassword({ email, password })
      if (!error) return { status: 'ok' }
      const message = friendlyEmailAuthError(error.message)
      if (message === EMAIL_NOT_CONFIRMED) typed.current = { email, password }
      return { status: 'error', message }
    })
  }

  /** The last code, when it went to this address for the same person. */
  function lastCodeTo(flow: EmailCodeFlow, email: string): EmailCode | null {
    const last = lastCode.current
    if (!last || last.flow !== flow || !sameAddress(last.email, email)) return null
    return flow === 'signup' || last.userId === now.current.user?.id ? last : null
  }

  function noteCodeSent(flow: EmailCodeFlow, email: string): void {
    const userId = flow === 'guest_save' ? now.current.user?.id : undefined
    const code: EmailCode = { flow, email, sentAt: Date.now(), userId }
    lastCode.current = code
    // A guest signing in to another account opens as that guest after a restart, not on this screen.
    if (flow === 'guest_save' || !now.current.user) keepCode(code)
    track({ name: 'email_code_sent', props: { flow } })
  }

  /** Under a minute since a code went to this address: opens its screen again instead of asking for another. */
  function backToLastCode(flow: EmailCodeFlow, email: string): boolean {
    const last = lastCodeTo(flow, email)
    if (!last || secondsToWait(last.sentAt) === 0) return false
    if (flow === 'guest_save' || !now.current.user) keepCode({ ...last, closed: undefined })
    return true
  }

  function setEmailCodeOpen(open: boolean): void {
    const user = now.current.user
    const code = waitingCode.current
    if (!user) {
      if (!open && code?.flow === 'signup') keepCode(null)
      return
    }
    const email = openSession.current?.user.new_email
    if (code) keepCode({ ...code, closed: open ? undefined : true })
    // The server knows of one this phone has no note of.
    else if (open && user.is_anonymous && email) keepCode({ flow: 'guest_save', email, sentAt: 0, userId: user.id })
  }

  async function sendEmailCode(flow: EmailCodeFlow, email: string): Promise<WayInResult> {
    if (flow === 'signup') {
      return byEmail(async () => {
        const { error } = await getSupabase().auth.resend({ type: 'signup', email })
        if (error) return { status: 'error', message: friendlyEmailCodeError(error) }
        noteCodeSent(flow, email)
        return { status: 'ok' }
      })
    }
    if (!(await reach())) return { status: 'offline' }
    // `resend` does nothing for a guest, so the save is asked for again.
    const { data, error } = await getSupabase().auth.updateUser({ email })
    if (error) return { status: 'error', message: friendlyEmailCodeError(error) }
    if (waitsForCode(data.user)) noteCodeSent(flow, email)
    return { status: 'ok' }
  }

  /**
   * The code was refused, but an earlier try got no answer: it may have been
   * taken then, and each code works once. Looks whether the account is confirmed.
   */
  async function codeWasTaken(flow: EmailCodeFlow, email: string): Promise<boolean> {
    if (flow === 'guest_save') {
      const { data } = await getSupabase().auth.refreshSession()
      return Boolean(data.user && !data.user.is_anonymous)
    }
    if (!typed.current || !sameAddress(typed.current.email, email)) return false
    const { error } = await getSupabase().auth.signInWithPassword({ email, password: typed.current.password })
    return !error
  }

  async function verifyEmailCode(flow: EmailCodeFlow, email: string, code: string): Promise<WayInResult> {
    const verify = async (): Promise<WayInResult> => {
      const { data, error } = await getSupabase().auth.verifyOtp({ email, token: code, type: flow === 'signup' ? 'email' : 'email_change' })
      if (error || !data.session) {
        const message = friendlyEmailCodeError(error)
        const wrong = message === RESET_CODE_FAILED
        if (!wrong) unansweredCode.current = code
        if (!wrong || unansweredCode.current !== code || !(await codeWasTaken(flow, email))) return { status: 'error', message }
      }
      unansweredCode.current = null
      lastCode.current = null
      track({ name: 'email_code_verified', props: { flow } })
      void setTypedPassword(email)
      return { status: 'ok' }
    }
    if (flow === 'signup') return byEmail(verify)
    return (await reach()) ? verify() : { status: 'offline' }
  }

  /**
   * The password last typed is the one that works (#931): Supabase keeps the first one when an address signs up
   * twice, and its guide sets a guest's after the code. Most of the time it is there already.
   */
  async function setTypedPassword(email: string): Promise<void> {
    const last = typed.current
    typed.current = null
    const userId = now.current.user?.id
    if (!last || !userId || !sameAddress(last.email, email)) return
    for (let tries = 0; tries < 2; tries++) {
      // Someone else may be signed in by the second try.
      if (now.current.user?.id !== userId) return
      const { error } = await getSupabase().auth.updateUser({ password: last.password })
      if (!error || isSamePassword(error)) return
      console.error('Setting the password after the code failed:', error.message)
    }
    if (now.current.user?.id === userId) {
      showToast("We couldn't check that your password was saved. If it doesn't work next time, use Forgot password?", 'info', LONG_TOAST_MS)
    }
  }

  function sendPasswordReset(email: string): Promise<WayInResult> {
    return byEmail(async () => {
      const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
        redirectTo: passwordResetRedirectUrl(isNativeApp(), window.location.origin),
      })
      if (error) return { status: 'error', message: friendlyEmailAuthError(error.message) }
      track({ name: 'password_reset_requested' })
      return { status: 'ok' }
    })
  }

  function verifyResetCode(email: string, code: string): Promise<WayInResult> {
    return byEmail(async () => {
      const { error } = await getSupabase().auth.verifyOtp({ email, token: code, type: 'recovery' })
      if (error) return { status: 'error', message: friendlyResetCodeError(error.message) }
      track({ name: 'password_reset_code_verified' })
      // Supabase sends PASSWORD_RECOVERY too; this also covers listeners added later.
      notePasswordRecovery()
      return { status: 'ok' }
    })
  }

  async function updatePassword(password: string): Promise<string | null> {
    if (!(await reach())) return NEEDS_CONNECTION
    const { error } = await getSupabase().auth.updateUser({ password })
    if (error) return friendlyPasswordResetError(error.message)
    track({ name: 'password_reset_completed' })
    return null
  }

  function finishPasswordRecovery(): void {
    setPasswordRecovery(false)
  }

  /**
   * Every way in without a form: checks the connection afresh, puts back an
   * account still saved on this phone, and only then calls `start`.
   */
  async function enter(start: () => Promise<WayInResult>): Promise<WayInResult> {
    // Only a missing or placeholder key: nothing to check until the app is rebuilt.
    if (!configured && configError) return { status: 'error', message: configError }
    heldFor.current = null
    try {
      if (!(await reach())) return { status: 'offline' }
      return await describeWait(await wayIn.enter(start, { signedIn: Boolean(now.current.user) }))
    } catch (err) {
      console.error('Sign-in failed:', err)
      return { status: 'error', message: GUEST_FAILED }
    }
  }

  async function startOAuth(provider: Provider, link: boolean): Promise<WayInResult> {
    // Google and Apple sign-in run in the system browser and return to the app.
    if (!isNativeApp()) return { status: 'error', message: 'Google and Apple sign-in work in the Decanti app.' }
    // On iOS, Apple uses its own sheet instead of a web page.
    const err =
      provider === 'apple' && hasNativeAppleSignIn()
        ? await signInWithAppleNative({ link })
        : await startNativeOAuth(provider, { link })
    if (!err) return { status: 'ok' }
    const message = friendlyAuthError(err)
    return message === COULD_NOT_REACH ? { status: 'offline' } : { status: 'error', message }
  }

  function signInWithOAuth(provider: Provider): Promise<WayInResult> {
    return enter(() => startOAuth(provider, false))
  }

  function continueAsGuest(): Promise<WayInResult> {
    return enter(async () => {
      const code = loadRememberedReferralCode().trim()
      const data: Record<string, string> = { device_id: getDeviceId() }
      if (code) data.referral_code = code
      // No timeout: giving up on a sign-up the server got, then retrying, would make two accounts.
      const { error } = await getSupabase().auth.signInAnonymously({ options: { data } })
      if (!error) return { status: 'ok' }
      console.error('Guest sign-up failed:', error.message)
      return { status: 'error', message: friendlyGuestError(error.message) }
    })
  }

  function saveGuestWithOAuth(provider: Provider): Promise<WayInResult> {
    return enter(() => startOAuth(provider, true))
  }

  async function saveGuestWithEmail(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<SignUpResult> {
    if (!(await reach())) return { error: NEEDS_CONNECTION, needsConfirmation: false }
    const trimmedName = displayName?.trim()
    const before = typed.current
    if (before && before.name === trimmedName && backToLastCode('guest_save', email)) {
      typed.current = { email, password, name: trimmedName }
      return { error: null, needsConfirmation: true }
    }
    const change = { email, data: trimmedName ? { display_name: trimmedName } : undefined }
    let { data: result, error } = await getSupabase().auth.updateUser({ ...change, password })
    // An earlier try, perhaps with a mistyped address, has set it already: only the address is left to save (#931).
    if (isSamePassword(error)) ({ data: result, error } = await getSupabase().auth.updateUser(change))
    if (error) return { error: friendlyAuthError(friendlyEmailAuthError(error.message)), needsConfirmation: false }
    const needsConfirmation = waitsForCode(result.user)
    if (needsConfirmation) {
      typed.current = { email, password, name: trimmedName }
      noteCodeSent('guest_save', email)
    }
    return { error: null, needsConfirmation }
  }

  async function signOut(everywhere = true, notice?: string, accountDeleted = false): Promise<void> {
    // First, so the sign-out event that follows isn't taken for the server's.
    now.current.user = null
    now.current.launched = null
    // It may promise something for the account that is closing.
    dismissToast()
    await endSession(everywhere).catch((err) => {
      if (!accountDeleted) throw err
      console.error('Removing the deleted account’s session failed:', err)
    })
    close()
    if (notice) setEndedNotice(notice)
    setPasswordRecovery(false)
    // Deleting the account has already cleared what was its own; the rest is someone else's (#768).
    if (!accountDeleted) {
      void import('../lib/howWasIt').then((m) => m.cancelAllHowWasIt())
      forgetFriendRequestAddresses()
    }
    resetAnalyticsUser(accountDeleted)
    await syncRevenueCatUser(null).catch(() => {})
  }

  async function leaveSavedAccount(onAnswer?: () => void): Promise<boolean> {
    const isOpen = () => now.current.user !== null && now.current.away === null
    try {
      const account = await getSavedAccount()
      if (account) {
        if (!(await askConfirm(leaveAccountQuestion(account.guest, account.id ? loadOutbox(account.id).length : 0)))) return false
        onAnswer?.()
        // Once more: it can't be undone, and the last try may be a while ago.
        if (!isOpen()) {
          const code = await wayIn.check()
          if (code !== null) {
            showToast(NEEDS_CONNECTION)
            return false
          }
          const renewed = isOpen() ? null : await renewOnceMore(WAY_IN_TIMEOUT_MS)
          if (renewed) open(renewed, true)
        }
        // It came back, then or while the question was up: keep it.
        if (isOpen()) {
          showToast(stillSignedInText(account.guest), 'info', LONG_TOAST_MS)
          return false
        }
        // The server called it dead just now, and that has its own ending.
        if (!(await hasSavedSession())) return true
        heldFor.current = null
        allowLeaving(false)
        // Only here, as the question says: other phones stay signed in.
        await signOut(false)
        // Only what the question named. Another guest's wines, waiting for an answer, can't be got back any other way.
        if (account.guest && account.id) clearGuestCarryOver(account.id)
        // For the welcome screen that opens now, when this was asked from inside the app.
        setEndedNotice(wayInNoticeText('left', false))
      }
      return true
    } catch (err) {
      showError(GUEST_FAILED, err)
      return false
    }
  }

  function exitOffline(): void {
    setOfflineMode(false)
    localStorage.removeItem(OFFLINE_KEY)
  }

  // For a guest the server's word counts. Opened without it, what the phone noted has to do.
  const shownUser = session?.user ?? held
  const guestAddress = !shownUser?.is_anonymous ? undefined : session ? session.user.new_email : savedCode?.email
  const emailCode: EmailCode | null = !shownUser
    ? savedCode?.flow === 'signup' ? savedCode : null
    : !guestAddress
      ? null
      : savedCode?.userId === shownUser.id && sameAddress(savedCode.email, guestAddress)
        ? savedCode
        : session ? { flow: 'guest_save', email: guestAddress, sentAt: 0, userId: shownUser.id, closed: true } : null

  return (
    <AuthContext.Provider
      value={{
        configured,
        loading,
        session,
        user: session?.user ?? held,
        away,
        retryAccount,
        accountEnded,
        leaveEndedAccount,
        endedNotice,
        offlineMode: !configured || offlineMode,
        signUp,
        emailCode,
        emailCodeSentAt: (flow, email) => lastCodeTo(flow, email)?.sentAt ?? null,
        sendEmailCode,
        verifyEmailCode,
        setEmailCodeOpen,
        signIn,
        signInWithOAuth,
        isGuest: Boolean((session?.user ?? held)?.is_anonymous),
        continueAsGuest,
        saveGuestWithOAuth,
        recheckConnection: wayIn.recheck,
        canLeave,
        leaveSavedAccount,
        saveGuestWithEmail,
        signOut: (notice, accountDeleted) => signOut(true, notice, accountDeleted),
        exitOffline,
        configError,
        sendPasswordReset,
        verifyResetCode,
        passwordRecovery: passwordRecovery && Boolean(session),
        resetLinkError,
        clearResetLinkError: () => setResetLinkError(null),
        updatePassword,
        finishPasswordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

/**
 * Marks this account's one `signed_up` as sent (#396). Resolves true for the
 * first caller only, false once claimed, null when it can't be decided (no
 * profile row yet, or the RPC isn't deployed); analytics retries next session.
 */
async function claimSignupEvent(): Promise<boolean | null> {
  const { data, error } = await getSupabase().rpc('claim_signup_event')
  if (error) throw error
  return typeof data === 'boolean' ? data : null
}
