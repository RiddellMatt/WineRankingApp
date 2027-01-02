import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createAccountGate } from './accountGate'
import { createNativeAuthStorage } from './capacitorAuthStorage'
import { createJwtFutureRetryFetch } from './jwtFutureRetry'
import { createSavedSession } from './savedSession'
import { getSupabaseEnv, looksLikePlaceholderConfig } from './supabaseConfig'
import { SAVE_WAIT_MS, withTimeLimit } from './timeLimit'

const { url, anonKey } = getSupabaseEnv()

export const isSupabaseConfigured =
  Boolean(url && anonKey) && !looksLikePlaceholderConfig(url, anonKey)

let client: SupabaseClient | null = null

/** The name supabase-js picks by default, spelled out so savedSession looks in the same place. */
const sessionKey = isSupabaseConfigured ? `sb-${new URL(url!).hostname.split('.')[0]}-auth-token` : ''
const savedSession = createSavedSession(() => createNativeAuthStorage() ?? localStorage, sessionKey)

const gate = createAccountGate(anonKey ?? '')

/** Whether an access token may still be used. */
export const tokenHolds = gate.holds

/** Hears each time the server accepts an account's token, whatever the request was for. */
export const whenAccountAnswers = gate.whenAnswered

/** Requests to cancel on a signal, for a library call that takes none: by the end of their address. */
const cancellable = new Map<string, AbortSignal>()

export async function cancelledBy<T>(signal: AbortSignal | undefined, path: string, send: () => Promise<T>): Promise<T> {
  if (signal) cancellable.set(path, signal)
  try {
    return await send()
  } finally {
    cancellable.delete(path)
  }
}

const cancelling = (send: typeof fetch): typeof fetch => (input, init) => {
  const address = input instanceof Request ? input.url : String(input)
  const signal = [...cancellable].find(([path]) => address.endsWith(path))?.[1]
  return send(input, signal ? { ...init, signal } : init)
}

/** The server's code, here, for a session that isn't the guest's who asked. */
const OTHER_ACCOUNT = 'other_account'

/** One for each code a guest has on its way: whether an account is that guest's. Tries can overlap. */
const savingGuests = new Set<(id: string | undefined) => boolean>()

function savesGuest(input: RequestInfo | URL, init?: RequestInit): boolean {
  const address = input instanceof Request ? input.url : String(input)
  return /\/auth\/v1\/verify(\?|$)/.test(address) && (JSON.parse(String(init?.body ?? 'null')) as { type?: string } | null)?.type === 'email_change'
}

/**
 * An accepted code only ever saves the guest who is on this phone (#1081). auth-js stores and announces whatever
 * session it is handed, so one for any other account is turned into a refusal before auth-js sees it, and ended.
 */
const onlyThisGuest = (send: typeof fetch): typeof fetch => async (input, init) => {
  const response = await send(input, init)
  if (!response.ok || !savesGuest(input, init)) return response
  const answer = (await response.clone().json().catch(() => null)) as { access_token?: string; user?: { id?: string } } | null
  if (!answer?.access_token || [...savingGuests].some((isOpen) => isOpen(answer.user?.id))) return response
  void spareAuth().admin.signOut(answer.access_token, 'local').catch(() => {})
  return new Response(JSON.stringify({ code: OTHER_ACCOUNT, error_code: OTHER_ACCOUNT, message: 'Not the account that asked' }), { status: 409, headers: { 'content-type': 'application/json' } })
}

/** Whether this is the code for the open guest's own request (`20270119_own_email_code.sql`). Throws without an answer. */
async function isOwnCode(code: string): Promise<boolean> {
  const { data, error } = await withTimeLimit(SAVE_WAIT_MS, async (signal) => getSupabase().rpc('is_my_email_code', { code }).abortSignal(signal))
  if (error) throw error
  if (typeof data !== 'boolean') throw new Error('No answer about the code')
  return data
}

/**
 * Sends a guest's code, once it is checked against their own request (#1136). Without a clear yes it isn't sent:
 * `sent` is false then. `isOpen` is asked again when each answer arrives. `otherAccount`: the code was accepted,
 * but not for them, and nothing on this phone has changed.
 */
export async function verifyCodeOfGuest(guest: string, email: string, token: string, isOpen: (id: string | undefined) => boolean) {
  const unsent = (error: { message: string; code?: string } | null) => ({ session: null, error, otherAccount: false, sent: false })
  try {
    // A refusal reads as the server's own for a wrong code.
    if (!(await isOwnCode(token))) return unsent({ code: 'otp_expired', message: 'Token has expired or is invalid' })
  } catch (error) {
    console.error('Checking the code failed:', error)
    return unsent(error as { message: string })
  }
  // They left while it was being checked.
  if (!isOpen(guest)) return unsent(null)
  savingGuests.add(isOpen)
  try {
    const { data, error } = await getSupabase().auth.verifyOtp({ email, token, type: 'email_change' })
    return { session: data.session, error, otherAccount: error?.code === OTHER_ACCOUNT, sent: true }
  } finally {
    savingGuests.delete(isOpen)
  }
}

/** Undefined when the browser blocks it: auth-js then keeps the session in memory. */
function browserStorage(): Storage | undefined {
  try {
    const probe = `${sessionKey}-probe`
    localStorage.setItem(probe, '1')
    localStorage.removeItem(probe)
    return localStorage
  } catch {
    return undefined
  }
}

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  }
  if (!client) {
    const storage = createNativeAuthStorage() ?? browserStorage()
    client = createClient(url!, anonKey!, {
      auth: {
        flowType: 'pkce',
        storageKey: sessionKey,
        detectSessionInUrl: true,
        ...(storage ? { storage: savedSession.keepingStorage(storage) } : {}),
      },
      global: {
        fetch: onlyThisGuest(cancelling(gate.guard(savedSession.keepingFetch(createJwtFutureRetryFetch())))),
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

/** Whether this session is from before the guest saved the account, or another account signed in: it must not open the app again. */
export const isReplaced = savedSession.isReplaced

/** A connection check ended: whether the server answered it. */
export const heardFromServer = savedSession.heardFromServer

/** Whether the saved account keeps failing to renew with the server answering, so the person may give it up (#452). */
export const savedAccountWontRenew = savedSession.wontRenew

/** Whether the newest renewal to end didn't bring the account back. */
export const renewalFailed = savedSession.lastFailed

/**
 * Asks for something only this account can read, with the token it has: whether
 * the account can be used, whatever the connection check says (#452). Sent
 * directly, because the client holds every request back while it renews.
 */
export async function accountAnswers({ user, access_token }: { user: { id: string }; access_token: string }, timeoutMs: number): Promise<boolean> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeoutMs)
  try {
    const response = await gate.guard(createJwtFutureRetryFetch())(`${url!.replace(/\/$/, '')}/rest/v1/profiles?select=id&id=eq.${user.id}`, {
      headers: { apikey: anonKey!, Authorization: `Bearer ${access_token}` },
      cache: 'no-store',
      signal: abort.signal,
    })
    return response.ok && Array.isArray(await response.json())
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** Whose session the server said is dead, if that was its last word. */
export const whoDied = savedSession.whoDied

/** auth-js answers with a failed renewal for this long (its REFRESH_FAILURE_COOLDOWN_MS); we ask again sooner. */
const FAILURE_KEPT_MS = 60_000
const ASK_AGAIN_MS = 15_000

/**
 * The saved account, renewed first if its token ran out. For a minute after a
 * failed renewal auth-js answers with that failure instead of asking again. One
 * from before the connection came back says nothing now, and one from a while
 * ago would keep a returning server waiting, so both are dropped (a private
 * field: if auth-js renames it, the account opens up to a minute later).
 * auth-js still shares the renewal in flight, so two never run at once.
 */
export function reopenSavedAccount(): ReturnType<SupabaseClient['auth']['getSession']> {
  const auth = getSupabase().auth as SupabaseClient['auth'] & { lastRefreshFailure?: { expiresAt: number } | null }
  const failure = auth.lastRefreshFailure
  if (failure && (savedSession.untried() || Date.now() - (failure.expiresAt - FAILURE_KEPT_MS) > ASK_AGAIN_MS)) auth.lastRefreshFailure = null
  return auth.getSession()
}

/** One more renewal, sent now, before someone gives the account up: the session, or null if that didn't bring it back (#452). */
export async function renewOnceMore(timeoutMs: number) {
  const auth = getSupabase().auth as SupabaseClient['auth'] & { lastRefreshFailure?: unknown }
  auth.lastRefreshFailure = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const answered = Promise.race([savedSession.tryNow(), new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs) })])
  // auth-js goes on trying after a failure, so stop at the first answer, with a moment to store a good one.
  const failed = answered.then(() => new Promise<null>((resolve) => { setTimeout(resolve, 500, null) }))
  const renewed = await Promise.race([auth.getSession().then(({ data }) => data.session, () => null), failed])
  clearTimeout(timer)
  return renewed
}

let spares = 0
/** A client that saves nothing, for ending a session without touching the one on this phone. */
const spareAuth = () =>
  createClient(url!, anonKey!, {
    auth: { storageKey: `${sessionKey}-ending-${++spares}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: createJwtFutureRetryFetch() },
  }).auth

/**
 * The person's own sign-out: the session leaves this phone at once, even without
 * a connection. `everywhere` is false when they were told only this phone signs out.
 */
export function endSession(everywhere = true): Promise<void> {
  return savedSession.end(getSupabase().auth, spareAuth, everywhere)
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

/** What friends and pending requests can see of someone's profile: friend_profiles() and the find-friend function. */
export type FriendProfileRow = Pick<ProfileRow, 'id' | 'display_name' | 'avatar_url'>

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
