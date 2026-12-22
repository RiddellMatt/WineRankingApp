import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createNativeAuthStorage } from './capacitorAuthStorage'
import { createJwtFutureRetryFetch } from './jwtFutureRetry'
import { createSavedSession } from './savedSession'
import { getSupabaseEnv, looksLikePlaceholderConfig } from './supabaseConfig'

const { url, anonKey } = getSupabaseEnv()

export const isSupabaseConfigured =
  Boolean(url && anonKey) && !looksLikePlaceholderConfig(url, anonKey)

let client: SupabaseClient | null = null

/** The name supabase-js picks by default, spelled out so savedSession looks in the same place. */
const sessionKey = isSupabaseConfigured ? `sb-${new URL(url!).hostname.split('.')[0]}-auth-token` : ''
const savedSession = createSavedSession(() => createNativeAuthStorage() ?? localStorage, sessionKey)

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  }
  if (!client) {
    const nativeStorage = createNativeAuthStorage()
    client = createClient(url!, anonKey!, {
      auth: {
        flowType: 'pkce',
        storageKey: sessionKey,
        detectSessionInUrl: true,
        ...(nativeStorage ? { storage: nativeStorage } : {}),
      },
      global: {
        fetch: savedSession.keepingFetch(createJwtFutureRetryFetch()),
      },
    })
  }
  return client
}

/**
 * Whether a session is stored on this phone, even an expired one that can't be
 * refreshed yet. Asking auth-js would wait for that refresh.
 */
export const hasSavedSession = savedSession.exists

/** Whose session that is, or null when there is none. */
export const getSavedAccount = savedSession.account

/** Whether the person signed out of this session on this phone. */
export const wasSignedOut = savedSession.wasEnded

/** A connection check ended: whether the server answered it. */
export const heardFromServer = savedSession.heardFromServer

/** Whether the saved account keeps failing to renew with the server answering, so the person may give it up (#452). */
export const savedAccountWontRenew = savedSession.wontRenew

/**
 * The saved account, renewed first if its token ran out. For a minute after a
 * failed renewal auth-js answers with that failure instead of asking again. One
 * from before the connection came back says nothing now, so it is dropped (a
 * private field: if auth-js renames it, the account opens up to a minute later).
 * auth-js still shares the renewal in flight, so two never run at once.
 */
export function reopenSavedAccount(): ReturnType<SupabaseClient['auth']['getSession']> {
  const { auth } = getSupabase()
  if (savedSession.untried()) (auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null
  return auth.getSession()
}

let signOuts = 0
/** The person's own sign-out: the session leaves this phone at once, even without a connection. */
export function endSession(): Promise<void> {
  return savedSession.end(getSupabase().auth, () =>
    createClient(url!, anonKey!, {
      auth: { storageKey: `${sessionKey}-ending-${++signOuts}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: createJwtFutureRetryFetch() },
    }).auth,
  )
}

export interface ProfileRow {
  id: string
  display_name: string
  email: string
  avatar_url: string | null
  is_pro?: boolean | null
  pro_until?: string | null
  bonus_pro_days?: number | null
  referral_code?: string | null
  referral_status?: string | null
  qualified_referral_count?: number | null
  ranking_preference?: string | null
}

export interface WineRow {
  id: string
  user_id: string
  name: string
  winery: string
  vintage: number | null
  type: string
  varietal: string
  region: string
  price: number | null
  glass_price?: number | null
  bottle_price?: number | null
  rating: number
  rating_enjoyment?: number | null
  rating_value?: number | null
  rating_buy_again?: number | null
  /** 5 = legacy half stars. 10 = quarter steps out of 10. */
  rating_scale?: number | null
  notes: string
  tasting_tags?: string[] | null
  with_friend_ids?: string[] | null
  /** Added by the 20261211 wine comparisons migration. */
  compared_with_ids?: string[] | null
  purchased_at: string
  tried_on?: string | null
  pours?: { triedOn?: string | null; tried_on?: string | null }[] | null
  photo_urls?: string[] | null
  taste: Record<string, number>
  taste_source: string | null
  status?: string | null
  added_at: number
}

export interface FriendshipRow {
  id: string
  requester_id: string
  addressee_id: string
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
}
