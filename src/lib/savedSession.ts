/**
 * The session auth-js saves on this phone, read and removed without waiting for
 * auth-js, which would first try to refresh an expired one (#428).
 *
 * Only `end`, the person's own sign-out, removes it here. Every other failure
 * keeps it, unless the server says the session is dead (`keepingFetch`).
 */
import type { SupabaseClient, SupportedStorage } from '@supabase/supabase-js'

interface Saved {
  access_token: string
  refresh_token: string
  /** Seconds since 1970. */
  expires_at?: number
  user?: { id?: string; is_anonymous?: boolean }
}

/** Whose session is saved on the phone. */
export interface SavedAccount {
  id: string | undefined
  guest: boolean
}

/** The server's codes (auth-js, error-codes.ts) for a session that can't come back. */
const DEAD_SESSION = new Set([
  'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_not_found', 'user_banned',
])

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The token a request would renew, or null when it isn't a refresh. */
function refreshTokenIn(input: RequestInfo | URL, init?: RequestInit): string | null {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!url.includes('/auth/v1/token?grant_type=refresh_token')) return null
  try {
    return (JSON.parse(String(init?.body)) as { refresh_token?: string }).refresh_token ?? ''
  } catch {
    return ''
  }
}

export function createSavedSession(storage: () => SupportedStorage, key: string) {
  /** Refresh tokens someone signed out of: never renewed again, so a refresh already on its way can't bring the account back. */
  const ended = new Set<string>()
  /** Each renewed refresh token, and the one it replaced. */
  const renewedFrom = new Map<string, string>()
  const isEnded = (token: string | undefined): boolean => token !== undefined && (ended.has(token) || isEnded(renewedFrom.get(token)))
  /** One for each refresh the server hasn't answered: stops waiting if its account was signed out. */
  const waiting = new Set<() => void>()

  /** The server's answer, or null once the person signs out. auth-js holds back the next sign-in until a refresh ends (#452). */
  async function untilEnded(token: string, answer: Promise<Response>): Promise<Response | null> {
    let look = () => {}
    const signedOut = new Promise<null>((resolve) => {
      look = () => { if (isEnded(token)) resolve(null) }
    })
    waiting.add(look)
    try {
      return await Promise.race([answer, signedOut])
    } finally {
      waiting.delete(look)
    }
  }

  async function read(): Promise<Saved | null> {
    const raw = await storage().getItem(key)
    if (!raw) return null
    try {
      const saved = JSON.parse(raw) as Saved | null
      return saved?.refresh_token ? saved : null
    } catch {
      // Not a session: auth-js throws it away too.
      return null
    }
  }

  const account = async (): Promise<SavedAccount | null> => {
    const saved = await read()
    if (!saved || isEnded(saved.refresh_token)) return null
    return { id: saved.user?.id, guest: Boolean(saved.user?.is_anonymous) }
  }
  const exists = async () => (await account()) !== null

  return {
    /** Whether a session is saved, even an expired one that can't be refreshed yet. */
    exists,

    /** Whose session that is, or null when there is none. */
    account,

    /** Whether the person signed out of this session, so it must not open the app. */
    wasEnded: (session: { refresh_token: string } | null) => isEnded(session?.refresh_token),

    /**
     * auth-js deletes the saved session when a refresh is refused for any reason
     * but a 5xx. Only the server's own word that the session is dead should do
     * that: anything else is reported as the server being unavailable, which
     * auth-js retries and keeps the session for.
     */
    keepingFetch(baseFetch: typeof fetch): typeof fetch {
      return async (input, init) => {
        const token = refreshTokenIn(input, init)
        if (token === null) return baseFetch(input, init)
        const signedOut = () => json(400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', message: 'Signed out' })
        if (isEnded(token)) return signedOut()
        const response = await untilEnded(token, baseFetch(input, init))
        if (!response || isEnded(token)) return signedOut()
        const body = (await response.clone().json().catch(() => null)) as Record<string, unknown> | null
        const renewed = response.ok && body?.access_token && body.refresh_token
        if (renewed && renewed !== token) renewedFrom.set(String(renewed), token)
        const clear = response.ok
          ? renewed
          : DEAD_SESSION.has(String(body?.code)) || DEAD_SESSION.has(String(body?.error_code))
        return clear ? response : json(503, { message: 'Service unavailable' })
      }
    },

    /**
     * Signs out. Resolves as soon as the session is off the phone, whatever the
     * connection. Then, in the background, auth-js is told and the server ends
     * the account's sessions, if it can be reached. `spare` makes a client that
     * saves nothing, for that last request.
     */
    async end(auth: SupabaseClient['auth'], spare: () => SupabaseClient['auth']): Promise<void> {
      const saved = await read()
      if (saved) ended.add(saved.refresh_token)
      for (const look of waiting) look()
      await storage().removeItem(key)

      const tellAuth = async () => {
        await auth.initialize()
        // Someone has signed in since.
        if (await exists()) return
        // Again, for a refresh that was being saved during the first. With nothing saved, auth-js sends nothing.
        await storage().removeItem(key)
        await auth.signOut({ scope: 'local' })
      }
      const tellServer = async () => {
        if (!saved) return
        const server = spare()
        let token: string | undefined = saved.access_token
        if ((saved.expires_at ?? 0) * 1000 <= Date.now()) {
          const { data } = await server.refreshSession({ refresh_token: saved.refresh_token })
          token = data.session?.access_token
        }
        // Someone may have signed in again by now, perhaps to the same account: leave that session alone.
        if (token) await server.admin.signOut(token, (await exists()) ? 'local' : 'global')
      }
      for (const tell of [tellAuth, tellServer]) tell().catch((err) => console.warn('Signed out on this phone only:', err))
    },
  }
}
