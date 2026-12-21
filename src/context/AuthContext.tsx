import {
  createContext,
  useContext,
  useEffect,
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
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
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
  friendlyAuthError,
  friendlyEmailAuthError,
  friendlyPasswordResetError,
  friendlyResetCodeError,
  friendlySupabaseConfigError,
  getSupabaseEnv,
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
  ) => Promise<SignUpResult>
  signIn: (email: string, password: string) => Promise<string | null>
  signInWithOAuth: (provider: Provider) => Promise<string | null>
  /** True for a guest (Supabase anonymous user) who has not saved the account yet. */
  isGuest: boolean
  /** Start a guest account so the app opens without a sign-up form. */
  continueAsGuest: () => Promise<string | null>
  /** Save a guest account with Apple or Google. Keeps the same user id and data. */
  saveGuestWithOAuth: (provider: Provider) => Promise<string | null>
  /** Save a guest account with an email and password. */
  saveGuestWithEmail: (email: string, password: string, displayName?: string) => Promise<SignUpResult>
  signOut: () => Promise<void>
  exitOffline: () => void
  configError: string | null
  /** Send the sign-up confirmation email again. */
  resendConfirmation: (email: string) => Promise<string | null>
  /** Email a link, and a code, to choose a new password. */
  sendPasswordReset: (email: string) => Promise<string | null>
  /** Sign in with the code from the reset email; the new-password screen follows. */
  verifyResetCode: (email: string, code: string) => Promise<string | null>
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
      if (cancelled) return
      setSession(nextSession)
      setLoading(false)
    })()

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (cancelled) return
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
      setSession(next)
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

  async function signUp(
    email: string,
    password: string,
    displayName?: string,
    referralCode?: string,
  ): Promise<SignUpResult> {
    const trimmedName = displayName?.trim()
    const code = (referralCode || loadRememberedReferralCode()).trim()
    const data: Record<string, string> = { device_id: getDeviceId() }
    if (trimmedName) data.display_name = trimmedName
    if (code) data.referral_code = code
    const { data: result, error } = await getSupabase().auth.signUp({
      email,
      password,
      options: { data },
    })
    if (error) return { error: friendlyEmailAuthError(error.message), needsConfirmation: false }
    // A session means the account is ready and the person is signed in.
    return { error: null, needsConfirmation: !result.session }
  }

  async function signIn(email: string, password: string): Promise<string | null> {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password })
    return error ? friendlyEmailAuthError(error.message) : null
  }

  async function resendConfirmation(email: string): Promise<string | null> {
    const { error } = await getSupabase().auth.resend({ type: 'signup', email })
    if (error) return friendlyEmailAuthError(error.message)
    track({ name: 'confirmation_email_resent' })
    return null
  }

  async function sendPasswordReset(email: string): Promise<string | null> {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: passwordResetRedirectUrl(isNativeApp(), window.location.origin),
    })
    if (error) return friendlyEmailAuthError(error.message)
    track({ name: 'password_reset_requested' })
    return null
  }

  async function verifyResetCode(email: string, code: string): Promise<string | null> {
    const { error } = await getSupabase().auth.verifyOtp({ email, token: code, type: 'recovery' })
    if (error) return friendlyResetCodeError(error.message)
    track({ name: 'password_reset_code_verified' })
    // Supabase sends PASSWORD_RECOVERY too; this also covers listeners added later.
    notePasswordRecovery()
    return null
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

  async function signInWithOAuth(provider: Provider): Promise<string | null> {
    if (configError) return configError

    // Google and Apple sign-in run in the system browser and return to the app.
    if (!isNativeApp()) return 'Google and Apple sign-in work in the Decanti app.'
    // On iOS, Apple uses its own sheet instead of a web page.
    if (provider === 'apple' && hasNativeAppleSignIn()) return signInWithAppleNative()
    const err = await startNativeOAuth(provider)
    return err ? friendlyAuthError(err) : null
  }

  async function continueAsGuest(): Promise<string | null> {
    if (configError) return configError
    const code = loadRememberedReferralCode().trim()
    const data: Record<string, string> = { device_id: getDeviceId() }
    if (code) data.referral_code = code
    const { error } = await getSupabase().auth.signInAnonymously({ options: { data } })
    return error ? friendlyAuthError(error.message) : null
  }

  async function saveGuestWithOAuth(provider: Provider): Promise<string | null> {
    if (configError) return configError
    if (!isNativeApp()) return 'Google and Apple sign-in work in the Decanti app.'
    if (provider === 'apple' && hasNativeAppleSignIn()) return signInWithAppleNative({ link: true })
    const err = await startNativeOAuth(provider, { link: true })
    return err ? friendlyAuthError(err) : null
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
    await getSupabase().auth.signOut()
    void import('../lib/howWasIt').then((m) => m.cancelAllHowWasIt())
    await syncRevenueCatUser(null).catch(() => {})
    resetAnalyticsUser()
    setSession(null)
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
