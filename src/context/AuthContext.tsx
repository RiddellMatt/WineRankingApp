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
import { syncAnalyticsOptOut } from '../lib/analyticsOptOutSync'
import { startNativeOAuth } from '../lib/mobileOAuth'
import { hasNativeAppleSignIn, signInWithAppleNative } from '../lib/appleSignIn'
import { isNativeApp } from '../lib/platform'
import {
  endSession,
  getSavedAccount,
  getSupabase,
  hasSavedSession,
  heardFromServer,
  isSupabaseConfigured,
  reopenSavedAccount,
  savedAccountWontRenew,
  wasSignedOut,
} from '../lib/supabase'
import {
  createWayIn,
  leaveAccountQuestion,
  stillSignedInText,
  WAY_IN_TIMEOUT_MS,
  type WayInNotice,
  type WayInResult,
} from '../lib/authWayIn'
import { askConfirm, LONG_TOAST_MS, showError, showToast } from '../lib/feedback'
import { clearGuestCarryOver } from '../lib/guestCarryOver'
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
  friendlyAuthError,
  friendlyEmailAuthError,
  friendlyGuestError,
  friendlyPasswordResetError,
  friendlyResetCodeError,
  friendlySupabaseConfigError,
  getSupabaseEnv,
  GUEST_FAILED,
  looksLikePlaceholderConfig,
  verifySupabaseConnection,
} from '../lib/supabaseConfig'

interface AuthState {
  configured: boolean
  loading: boolean
  session: Session | null
  user: User | null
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
  /** Asks, then ends the saved account that can't be put back. Resolves true once nothing is saved. */
  leaveSavedAccount: () => Promise<boolean>
  /** Save a guest account with an email and password. */
  saveGuestWithEmail: (email: string, password: string, displayName?: string) => Promise<SignUpResult>
  signOut: () => Promise<void>
  exitOffline: () => void
  configError: string | null
  /** Send the sign-up confirmation email again. */
  resendConfirmation: (email: string) => Promise<string | null>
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
 * After sign-up: an error in plain words, or whether the person must open a
 * confirmation email first. When "Confirm email" is off in Supabase, sign-up
 * signs them straight in and there is no email to wait for.
 */
export type SignUpResult = { error: string | null; needsConfirmation: boolean }

const AuthContext = createContext<AuthState | null>(null)

/** A connection check slower than this takes "Use another account" away until the server answers again. */
const SLOW_CHECK_MS = 3000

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

  function allowLeaving(allowed: boolean) {
    mayLeave.current = allowed
    setCanLeave(allowed)
  }

  const [wayIn] = useState(() =>
    createWayIn({
      check: async () => {
        const { url, anonKey } = getSupabaseEnv()
        const turn = ++checks.current.begun
        const slow = setTimeout(allowLeaving, SLOW_CHECK_MS, false)
        const code = await verifySupabaseConnection(url ?? '', anonKey ?? '', WAY_IN_TIMEOUT_MS)
        clearTimeout(slow)
        // The key was refused at launch, but isn't now.
        if (code !== 'invalid_api_key') setConfigError(null)
        // Checks can overlap: an old one ending late says nothing new.
        if (turn > checks.current.heard) {
          checks.current.heard = turn
          heardFromServer(code === null)
          allowLeaving(code === null && savedAccountWontRenew())
        }
        return code
      },
      onRefused: (code) => friendlySupabaseConfigError(code) ?? GUEST_FAILED,
      hasSavedSession,
      getSession: reopenSavedAccount,
      onRestored: setSession,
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
    void verifySupabaseConnection(url, anonKey).then((code: string | null) => {
      if (cancelled) return
      setConfigError(friendlySupabaseConfigError(code))
      // No connection: stop waiting for the saved session. It can still arrive later.
      if (code) setLoading(false)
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
      setSession((open) => nextSession ?? open)
      setLoading(false)
    })()

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // A refresh that finished during a sign-out must not open the app again.
      if (cancelled || wasSignedOut(next)) return
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
      // The first event is the launch's answer too, and can be as late.
      setSession((open) => next ?? (event === 'INITIAL_SESSION' ? open : null))
      if (next) {
        setOfflineMode(false)
        localStorage.removeItem(OFFLINE_KEY)
      }
      setLoading(false)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [configured])

  useEffect(() => {
    if (configError) setLoading(false)
  }, [configError])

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
    }
    window.addEventListener('offline', onOffline)
    return () => window.removeEventListener('offline', onOffline)
  }, [])

  useEffect(() => {
    openSession.current = session
    sayWhoOpened(passwordRecovery)
  }, [session, passwordRecovery])

  useEffect(() => {
    const userId = session?.user?.id ?? null
    void syncRevenueCatUser(userId).catch((err) => {
      console.warn('RevenueCat user sync failed:', err)
    })
  }, [session?.user?.id])

  useEffect(() => {
    const user = session?.user
    if (!user) return
    identifyUser(user.id, {
      method: (user.app_metadata?.provider as string | undefined) ?? 'email',
      // Email sign-ups carry the code in metadata; Google and Apple keep it on the device.
      referred: Boolean(user.user_metadata?.referral_code || loadRememberedReferralCode()),
      // Only used on the device to tag test accounts (#397); not sent.
      email: user.email,
      claimSignup: claimSignupEvent,
    })
    syncAnalyticsOptOut(user)
  }, [session?.user])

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
    if (session) return send()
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
      const { data: created, error } = await getSupabase().auth.signUp({
        email,
        password,
        options: { data },
      })
      if (error) return { status: 'error', message: friendlyEmailAuthError(error.message) }
      // A session means the account is ready and the person is signed in.
      needsConfirmation = !created.session
      return { status: 'ok' }
    })
    return { ...result, needsConfirmation }
  }

  function signIn(email: string, password: string): Promise<WayInResult> {
    return byEmail(async () => {
      const { error } = await getSupabase().auth.signInWithPassword({ email, password })
      return error ? { status: 'error', message: friendlyEmailAuthError(error.message) } : { status: 'ok' }
    })
  }

  async function resendConfirmation(email: string): Promise<string | null> {
    const { error } = await getSupabase().auth.resend({ type: 'signup', email })
    if (error) return friendlyEmailAuthError(error.message)
    track({ name: 'confirmation_email_resent' })
    return null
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
      return await describeWait(await wayIn.enter(start, { signedIn: Boolean(session) }))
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
    const trimmedName = displayName?.trim()
    const { data: result, error } = await getSupabase().auth.updateUser({
      email,
      password,
      data: trimmedName ? { display_name: trimmedName } : undefined,
    })
    if (error) return { error: friendlyAuthError(friendlyEmailAuthError(error.message)), needsConfirmation: false }
    // When Supabase asks to confirm the address, the email waits in new_email.
    const needsConfirmation = Boolean(result.user?.new_email) && !result.user?.email
    return { error: null, needsConfirmation }
  }

  async function signOut(): Promise<void> {
    await endSession()
    setSession(null)
    setPasswordRecovery(false)
    void import('../lib/howWasIt').then((m) => m.cancelAllHowWasIt())
    resetAnalyticsUser()
    await syncRevenueCatUser(null).catch(() => {})
  }

  async function leaveSavedAccount(): Promise<boolean> {
    try {
      const account = await getSavedAccount()
      if (account) {
        if (!(await askConfirm(leaveAccountQuestion(account.guest)))) return false
        // It came back while the question was up: keep it.
        if (openSession.current) {
          showToast(stillSignedInText(account.guest), 'info', LONG_TOAST_MS)
          return false
        }
        heldFor.current = null
        allowLeaving(false)
        await signOut()
        // The next person here may be someone else: don't offer them these wines.
        clearGuestCarryOver()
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

  return (
    <AuthContext.Provider
      value={{
        configured,
        loading,
        session,
        user: session?.user ?? null,
        offlineMode: !configured || offlineMode,
        signUp,
        resendConfirmation,
        signIn,
        signInWithOAuth,
        isGuest: Boolean(session?.user?.is_anonymous),
        continueAsGuest,
        saveGuestWithOAuth,
        recheckConnection: wayIn.recheck,
        canLeave,
        leaveSavedAccount,
        saveGuestWithEmail,
        signOut,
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
