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
  cancelledBy,
  endSession,
  fromBeforeSave,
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
import {
  addressKey,
  CODE_WAIT_SECONDS,
  loadEmailCode,
  loadPasswordNotes,
  randomPassword,
  sameAddress,
  saveEmailCode,
  savePasswordNotes,
  secondsToWait,
  type EmailCode,
  type EmailCodeFlow,
  type PasswordNote,
} from '../lib/emailCode'
import { signedInBy } from '../lib/accountGate'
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
  secondsUntilNextEmail,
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
  /**
   * The right code signs in, or saves the guest's account. `newCode`: nobody is in yet, another code was emailed
   * because an earlier try got no answer and this one can't be used again.
   */
  verifyEmailCode: (flow: EmailCodeFlow, email: string, code: string) => Promise<WayInResult & { newCode?: true }>
  /** The code screen opened, so it comes back after a restart, or the person left it. */
  setEmailCodeOpen: (open: boolean) => void
  /** Email a link, and a code, to choose a new password. */
  sendPasswordReset: (email: string) => Promise<WayInResult>
  /** Sign in with the code from the reset email; the new-password screen follows. */
  verifyResetCode: (email: string, code: string) => Promise<WayInResult>
  /** Signed in from a reset link: choose a new password before the app opens. */
  passwordRecovery: boolean
  /** Signed in with a sign-up code, and the password isn't set yet: it has to be chosen before the app opens, also after a restart (#931). */
  passwordPending: boolean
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
export type SignUpResult = {
  error: string | null
  needsConfirmation: boolean
  /** Refused only because an email went out less than a minute ago: seconds until the next may. */
  waitSeconds?: number
}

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

/** When the last email went, from how long the server says to wait for the next. */
const sentAtFrom = (wait: number | null): number => Date.now() - (wait === null ? 0 : (CODE_WAIT_SECONDS - wait) * 1000)

/** Nothing is left to choose: signed in with the password itself, or with Google or Apple to an account without one. */
function passwordIsSettled({ access_token, user }: Session): boolean {
  const ways = signedInBy(access_token)
  if (ways.includes('password')) return true
  return ways.includes('oauth') && Array.isArray(user.identities) && !user.identities.some(({ provider }) => provider === 'email')
}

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
  /** What became of the code for an address: none sent, one without an answer, or one from the reset email. */
  const triedCode = useRef<Pick<EmailCode, 'email' | 'unanswered' | 'byReset' | 'noCode'> | null>(savedCode && { email: savedCode.email, unanswered: savedCode.unanswered, byReset: savedCode.byReset, noCode: savedCode.noCode })
  /** The address of a guest's save that got no answer: its email may have gone. */
  const unansweredSave = useRef<string | null>(null)
  /** The passwords still to be chosen after a sign-up code, by address. */
  const [notes, setNotes] = useState(loadPasswordNotes)
  const notesRef = useRef(notes)
  /** The write of the open account's password that may still be given up, and the one nobody typed. */
  const writing = useRef<AbortController | null>(null)
  const replacing = useRef<Promise<void> | null>(null)
  /** Who submitted a password of their own that the server has, or may have: no random one is written after it. */
  const chosenBy = useRef<string | null>(null)
  /** A sign-up code is being entered, up to its password being set. The ref is for code that runs between renders. */
  const [settling, setSettling] = useState(false)
  const settlingNow = useRef(false)

  const noteOf = (email: string): PasswordNote | undefined => notesRef.current[addressKey(email)]

  function keepNote(email: string, note: PasswordNote | null) {
    const next = { ...notesRef.current }
    if (note) next[addressKey(email)] = note
    else delete next[addressKey(email)]
    notesRef.current = next
    savePasswordNotes(next)
    setNotes(next)
  }

  const isPending = (user: User | null | undefined): boolean => Boolean(user?.email && !user.is_anonymous && noteOf(user.email))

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
    // The launch's renewal can end after the code that saved this guest's account.
    if (fromBeforeSave(next)) return
    now.current.user = next.user
    dropCodeOfOthers(next.user)
    if (next.user.email && isPending(next.user) && passwordIsSettled(next)) keepNote(next.user.email, null)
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

  // An accepted code whose new password did not get through: tried again when the account opens or is back, when
  // the connection returns and when the app is in front again, until it succeeds.
  useEffect(() => {
    const user = session?.user
    if (!user?.email || user.is_anonymous || away) return
    const email = user.email
    const retry = () => {
      if (document.visibilityState === 'hidden' || settlingNow.current || replacing.current || chosenBy.current === user.id) return
      if (now.current.user?.id === user.id && noteOf(email) === 'accepted') void replacePassword(email)
    }
    retry()
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', retry)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // An email went to this address moments ago, perhaps for a try whose answer got lost: there is a code to enter.
      const wait = secondsUntilNextEmail(error)
      if (wait !== null) {
        needsConfirmation = true
        noteCodeSent('signup', email, { sentAt: sentAtFrom(wait), noCode: false })
        return { status: 'ok' }
      }
      if (error) return { status: 'error', message: friendlyEmailAuthError(error.message) }
      // A session means the account is ready and the person is signed in.
      needsConfirmation = !created.session
      // For an address that has an account, the server answers with no identities and sends nothing.
      if (needsConfirmation) noteCodeSent('signup', email, { noCode: created.user?.identities?.length === 0 })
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

  const tried = (email: string) => (triedCode.current && sameAddress(triedCode.current.email, email) ? triedCode.current : null)

  function noteTried(next: NonNullable<typeof triedCode.current>): void {
    triedCode.current = { ...tried(next.email), ...next }
    const code = waitingCode.current
    if (code && sameAddress(code.email, next.email)) keepCode({ ...code, ...triedCode.current })
  }

  /** `noCode`: what this sign-up's answer said. Left out, what was last said of the address still holds. */
  function noteCodeSent(flow: EmailCodeFlow, email: string, { sentAt = Date.now(), byReset, noCode = Boolean(tried(email)?.noCode) }: { sentAt?: number; byReset?: true; noCode?: boolean } = {}): void {
    const userId = flow === 'guest_save' ? now.current.user?.id : undefined
    triedCode.current = { email, unanswered: tried(email)?.unanswered, byReset, noCode: noCode || undefined }
    unansweredSave.current = null
    const code: EmailCode = { flow, sentAt, userId, ...triedCode.current }
    lastCode.current = code
    // A guest signing in to another account opens as that guest after a restart, not on this screen.
    if (flow === 'guest_save' || !now.current.user) keepCode(code)
    track({ name: 'email_code_sent', props: { flow } })
  }

  /** Under a minute since a code went to this address: opens its screen again instead of asking for another. */
  function backToLastCode(flow: EmailCodeFlow, email: string): boolean {
    const last = lastCodeTo(flow, email)
    if (!last || secondsToWait(last.sentAt) === 0) return false
    if (flow === 'guest_save' || !now.current.user) keepCode({ ...last, ...tried(email), closed: undefined })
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
        if (tried(email)?.byReset) return sendResetCode(email)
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

  /** The first code may have been used up without its answer getting here: "Forgot password?"'s email has one that works either way. */
  async function sendResetCode(email: string): Promise<WayInResult> {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: passwordResetRedirectUrl(isNativeApp(), window.location.origin),
    })
    const wait = secondsUntilNextEmail(error)
    if (error && wait === null) return { status: 'error', message: friendlyEmailCodeError(error) }
    noteCodeSent('signup', email, { sentAt: sentAtFrom(wait), byReset: true })
    return { status: 'ok' }
  }

  async function verifySignUpCode(email: string, code: string): Promise<WayInResult & { newCode?: true }> {
    // Before the code goes: its answer can get lost, or the app closed, once it was accepted. Where the server
    // sent no code there is none to accept, and that account is never asked to choose a password.
    const had = noteOf(email)
    const none = !had && Boolean(tried(email)?.noCode)
    if (!had && !none) keepNote(email, 'sent')
    setSettling(true)
    settlingNow.current = true
    try {
      const { data, error } = await getSupabase().auth.verifyOtp({ email, token: code, type: tried(email)?.byReset ? 'recovery' : 'email' })
      if (error || !data.session) {
        const message = friendlyEmailCodeError(error)
        if (message !== RESET_CODE_FAILED) {
          if (!none) noteTried({ email, unanswered: code })
          return { status: 'error', message }
        }
        if (tried(email)?.unanswered !== code) {
          // Refused, and nothing earlier went unanswered: no account opened.
          if (!had) keepNote(email, null)
          return { status: 'error', message }
        }
        if (!(await codeWasTaken('signup', email))) {
          const sent = await sendResetCode(email)
          return sent.status === 'ok' ? { ...sent, newCode: true } : sent
        }
      }
      triedCode.current = null
      lastCode.current = null
      track({ name: 'email_code_verified', props: { flow: 'signup' } })
      // A code from the reset email asks for a new password; this one finishes a sign-up.
      setPasswordRecovery(false)
      await settlePassword(email)
      return { status: 'ok' }
    } finally {
      settlingNow.current = false
      setSettling(false)
    }
  }

  async function verifyGuestCode(email: string, code: string): Promise<WayInResult> {
    const { data, error } = await getSupabase().auth.verifyOtp({ email, token: code, type: 'email_change' })
    if (error || !data.session) {
      const message = friendlyEmailCodeError(error)
      const wrong = message === RESET_CODE_FAILED
      if (!wrong) noteTried({ email, unanswered: code })
      if (!wrong || tried(email)?.unanswered !== code || !(await codeWasTaken('guest_save', email))) return { status: 'error', message }
    }
    triedCode.current = null
    lastCode.current = null
    track({ name: 'email_code_verified', props: { flow: 'guest_save' } })
    void setGuestPassword(email)
    return { status: 'ok' }
  }

  async function verifyEmailCode(flow: EmailCodeFlow, email: string, code: string): Promise<WayInResult & { newCode?: true }> {
    if (flow === 'signup') return byEmail(() => verifySignUpCode(email, code))
    return (await reach()) ? verifyGuestCode(email, code) : { status: 'offline' }
  }

  /** What was typed with this address, taken out of memory. */
  function takeTyped(email: string): string | null {
    const last = typed.current
    typed.current = null
    return last && sameAddress(last.email, email) ? last.password : null
  }

  /**
   * A write of the open account's password, given up after the usual wait or on sign-out: null then,
   * whether or not the server ever answers.
   */
  async function inTime<T>(write: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const abort = new AbortController()
    writing.current = abort
    const timer = setTimeout(() => abort.abort(), WAY_IN_TIMEOUT_MS)
    const givenUp = new Promise<null>((resolve) => abort.signal.addEventListener('abort', () => resolve(null)))
    try {
      return await Promise.race([givenUp, write(abort.signal)])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Two tries at making this the open account's password. */
  async function setPassword(password: string, signal?: AbortSignal): Promise<boolean> {
    const userId = now.current.user?.id
    for (let tries = 0; tries < 2 && !signal?.aborted; tries++) {
      // Someone else may be signed in by the second try.
      if (!userId || now.current.user?.id !== userId) return false
      const { error } = await cancelledBy(signal, '/auth/v1/user', () => getSupabase().auth.updateUser({ password }))
      if (!error || isSamePassword(error)) return true
      console.error('Setting the password after the code failed:', error.message)
    }
    return false
  }

  /** An accepted code always replaces the account's password, also before one is chosen. */
  function replacePassword(email: string): Promise<void> {
    const write = inTime((signal) => setPassword(randomPassword(), signal)).then((done) => {
      if (done && noteOf(email)) keepNote(email, 'replaced')
    }).finally(() => {
      if (replacing.current === write) replacing.current = null
    })
    replacing.current = write
    return write
  }

  /**
   * After a sign-up code: the password typed with it is set before the app opens. When the app no longer has it,
   * or it can't be set, a random one is, `passwordPending` stays and the person chooses one (#931).
   */
  async function settlePassword(email: string): Promise<void> {
    const password = takeTyped(email)
    // Nothing is pending after signing in with that password itself.
    if (!noteOf(email)) return
    keepNote(email, 'accepted')
    if (password !== null && (await inTime((signal) => setPassword(password, signal)))) keepNote(email, null)
    else await replacePassword(email)
  }

  /** Supabase's guide sets a guest's password after the code. Most of the time it is there already. */
  async function setGuestPassword(email: string): Promise<void> {
    const userId = now.current.user?.id
    const password = takeTyped(email)
    if (password === null || (await setPassword(password)) || now.current.user?.id !== userId) return
    showToast("We couldn't check that your password was saved. If it doesn't work next time, use Forgot password?", 'info', LONG_TOAST_MS)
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
    // From here on, also while the account is being reached, so that nothing is written after this one.
    chosenBy.current = now.current.user?.id ?? null
    if (!(await reach())) {
      chosenBy.current = null
      return NEEDS_CONNECTION
    }
    const user = now.current.user
    if (!user?.email || !isPending(user)) {
      const { error } = await getSupabase().auth.updateUser({ password })
      if (error) return friendlyPasswordResetError(error.message)
      track({ name: 'password_reset_completed' })
      return null
    }
    // The random one must not land after this one.
    await replacing.current
    // They may have signed out during the wait.
    if (now.current.user?.id !== user.id) return null
    const answer = await inTime((signal) => cancelledBy(signal, '/auth/v1/user', () => getSupabase().auth.updateUser({ password })))
    if (!answer) return COULD_NOT_REACH
    // The one it has already is as good: an earlier try may have set it without an answer.
    if (answer.error && !isSamePassword(answer.error)) {
      // Refused, so it isn't there. Any other failure may have come after the server took it.
      if ((answer.error.status ?? 0) >= 400 && (answer.error.status ?? 0) < 500) chosenBy.current = null
      return friendlyPasswordResetError(answer.error.message)
    }
    // The screen stays to say that it was saved.
    setPasswordRecovery(true)
    keepNote(user.email, null)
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
    if (error) {
      const wait = secondsUntilNextEmail(error)
      // That email was the one for this address, perhaps from a try whose answer got lost: there is a code to enter.
      const known = lastCodeTo('guest_save', email)
      if (wait !== null && ((unansweredSave.current && sameAddress(unansweredSave.current, email)) || (known && secondsToWait(known.sentAt) > 0))) {
        typed.current = { email, password, name: trimmedName }
        noteCodeSent('guest_save', email, { sentAt: sentAtFrom(wait) })
        return { error: null, needsConfirmation: true }
      }
      const message = friendlyAuthError(friendlyEmailAuthError(error.message))
      // Within a minute of another code the server would have refused, so nothing went.
      const last = lastCode.current
      if (message === COULD_NOT_REACH && !(last?.flow === 'guest_save' && secondsToWait(last.sentAt) > 0)) unansweredSave.current = email
      disownCode(email)
      return { error: message, needsConfirmation: false, ...(wait !== null && { waitSeconds: wait }) }
    }
    const needsConfirmation = waitsForCode(result.user)
    if (needsConfirmation) {
      typed.current = { email, password, name: trimmedName }
      noteCodeSent('guest_save', email)
    }
    return { error: null, needsConfirmation }
  }

  /** A guest entered another address: the one their code went to was a mistake, so the card no longer names it. */
  function disownCode(entered: string): void {
    const userId = now.current.user?.id
    const email = openSession.current?.user.new_email ?? waitingCode.current?.email
    if (email && !sameAddress(email, entered)) keepCode({ flow: 'guest_save', email, sentAt: lastCodeTo('guest_save', email)?.sentAt ?? 0, userId, closed: true, mistyped: true })
  }

  async function signOut(everywhere = true, notice?: string, accountDeleted = false): Promise<void> {
    const leaving = openSession.current?.user.email ?? now.current.user?.email
    // A password write nobody has answered must not hold this up, or land afterwards.
    writing.current?.abort()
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
    if (accountDeleted) {
      if (leaving) keepNote(leaving, null)
    } else {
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
        ? savedCode.mistyped ? null : savedCode
        : session ? { flow: 'guest_save', email: guestAddress, sentAt: 0, userId: shownUser.id, closed: true } : null

  const passwordPending = Boolean(shownUser?.email && !shownUser.is_anonymous && notes[addressKey(shownUser.email)])

  return (
    <AuthContext.Provider
      value={{
        configured,
        // The app doesn't open while the password typed with the code is being set.
        loading: loading || (settling && passwordPending),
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
        passwordPending,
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
