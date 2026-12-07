import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { Provider, Session, User } from '@supabase/supabase-js'
import { authRedirectUrl, cleanAuthParamsFromUrl } from '../lib/authRedirect'
import { syncRevenueCatUser } from '../lib/revenueCat'
import { identifyUser, resetAnalyticsUser } from '../lib/analytics'
import { startNativeOAuth } from '../lib/mobileOAuth'
import { isNativeApp } from '../lib/platform'
import {
  completeWebOAuthFromUrl,
  emitWebOAuthError,
  isWebOAuthCallback,
} from '../lib/webOAuth'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { STORAGE_PREFIX } from '../brand'
import { getDeviceId, loadRememberedReferralCode } from '../lib/referrals'
import {
  friendlyAuthError,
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
  ) => Promise<string | null>
  signIn: (email: string, password: string) => Promise<string | null>
  signInWithOAuth: (provider: Provider) => Promise<string | null>
  signOut: () => Promise<void>
  exitOffline: () => void
  configError: string | null
}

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
      if (nextSession) cleanAuthParamsFromUrl()
      setLoading(false)
    })()

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (cancelled) return
      setSession(next)
      if (next) {
        setOfflineMode(false)
        localStorage.removeItem(OFFLINE_KEY)
        if (event === 'SIGNED_IN') cleanAuthParamsFromUrl()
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

  // Safari / GitHub Pages: finish OAuth when Google redirects back with ?code=
  useEffect(() => {
    if (!configured || !isWebOAuthCallback()) return

    let cancelled = false
    setLoading(true)

    void completeWebOAuthFromUrl(window.location.href).then((err) => {
      if (cancelled) return
      if (err) emitWebOAuthError(err)
      cleanAuthParamsFromUrl()
      setLoading(false)
    })

    return () => {
      cancelled = true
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
      createdAt: user.created_at,
      method: (user.app_metadata?.provider as string | undefined) ?? 'email',
    })
  }, [session?.user])

  async function signUp(
    email: string,
    password: string,
    displayName?: string,
    referralCode?: string,
  ): Promise<string | null> {
    const trimmedName = displayName?.trim()
    const code = (referralCode || loadRememberedReferralCode()).trim()
    const data: Record<string, string> = { device_id: getDeviceId() }
    if (trimmedName) data.display_name = trimmedName
    if (code) data.referral_code = code
    const { error } = await getSupabase().auth.signUp({
      email,
      password,
      options: { data },
    })
    return error?.message ?? null
  }

  async function signIn(email: string, password: string): Promise<string | null> {
    const { error } = await getSupabase().auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }

  async function signInWithOAuth(provider: Provider): Promise<string | null> {
    if (configError) return configError

    if (isNativeApp()) {
      const err = await startNativeOAuth(provider)
      return err ? friendlyAuthError(err) : null
    }

    const options: { redirectTo: string; scopes?: string } = {
      redirectTo: authRedirectUrl(),
    }
    if (provider === 'apple') {
      options.scopes = 'name email'
    }

    const { error } = await getSupabase().auth.signInWithOAuth({ provider, options })
    return error ? friendlyAuthError(error.message) : null
  }

  async function signOut(): Promise<void> {
    await getSupabase().auth.signOut()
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
        signIn,
        signInWithOAuth,
        signOut,
        exitOffline,
        configError,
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
