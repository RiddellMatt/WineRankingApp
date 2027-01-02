/**
 * Nothing goes to an account's data without that account's own token, and only
 * while it still holds (#452). When a renewal fails, supabase-js quietly falls
 * back to the public key, and a function call can carry a token that ran out:
 * both are stopped here, in the one place every request passes through, and
 * look like a lost connection to whoever sent them, so a change stays queued.
 * So is a write that says it is one account's, carrying another's token: someone
 * else signed in while it was on its way.
 */

/** A token this close to its end could run out on the way. */
const MARGIN_MS = 5000

const ACCOUNT_DATA = /\/(rest|storage|functions)\/v1\/|\/auth\/v1\/user(\/|\?|$)/
const NEW_TOKEN = /\/auth\/v1\/(token|signup|verify)(\?|$)/

export const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

export function bearerOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined))
  return /^bearer (.+)$/i.exec(headers.get('authorization') ?? '')?.[1] ?? null
}

/** What a token says about itself: when it runs out, whose it is, and which sign-in it came from. */
export function claims(token: string): { exp?: number; sub?: string; session_id?: string; amr?: { method?: string }[] } {
  try {
    const body = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')
    return (JSON.parse(atob(body)) as ReturnType<typeof claims> | null) ?? {}
  } catch {
    return {}
  }
}

/** How its session was signed in, in the server's words: 'password', 'oauth' (Google and Apple) or 'otp' (an emailed code). */
export const signedInBy = (token: string): string[] => {
  const { amr } = claims(token)
  return Array.isArray(amr) ? amr.flatMap(({ method }) => method ?? []) : []
}

/** When a token runs out by its own word, in ms. 0 when it doesn't say. */
const endOf = (token: string): number => Number(claims(token).exp ?? 0) * 1000

const PHOTO_FOLDER = /^\/storage\/v1\/object\/(?:list\/)?wine-photos(?:\/([^/]+)\/)?/

/** The accounts a write says it is for: the owner of each row, or of the photos' folder. */
function ownersOf(url: string, input: RequestInfo | URL, init?: RequestInit): string[] {
  const { pathname, searchParams } = new URL(url)
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (method === 'GET' || method === 'HEAD') return []
  const body = (): unknown => {
    try {
      return typeof init?.body === 'string' ? JSON.parse(init.body) : null
    } catch {
      return null
    }
  }
  const photos = PHOTO_FOLDER.exec(pathname)
  if (photos) {
    if (photos[1]) return [photos[1]]
    const { prefix, prefixes } = (body() ?? {}) as { prefix?: string; prefixes?: string[] }
    return [prefix, ...(prefixes ?? [])].flatMap((path) => path?.split('/')[0] ?? [])
  }
  if (!pathname.startsWith('/rest/v1/') || pathname.startsWith('/rest/v1/rpc/')) return []
  const rows = [body()].flat() as ({ user_id?: unknown } | null)[]
  const named = /^eq\.(.+)$/.exec(searchParams.get('user_id') ?? '')?.[1]
  return [named, ...rows.map((row) => row?.user_id)].filter((id): id is string => typeof id === 'string')
}

export function createAccountGate(publicKey: string) {
  /** Tokens received since the app opened, by this phone's clock, which may not agree with the server's. */
  const received = new Map<string, number>()
  const listeners = new Set<(token: string) => void>()

  const holds = (token: string | null | undefined): boolean =>
    Boolean(token) && token !== publicKey && (received.get(token!) ?? endOf(token!)) - Date.now() > MARGIN_MS

  return {
    /** Whether this token may still be used. */
    holds,

    /** Calls `listen` with the token whenever the server accepts it, or gives a new one. Returns the way to stop. */
    whenAnswered(listen: (token: string) => void): () => void {
      listeners.add(listen)
      return () => void listeners.delete(listen)
    },

    guard(baseFetch: typeof fetch): typeof fetch {
      return async (input, init) => {
        const url = urlOf(input)
        const accountData = ACCOUNT_DATA.test(url)
        const token = accountData ? bearerOf(input, init) : null
        if (accountData && (!holds(token) || ownersOf(url, input, init).some((owner) => owner !== claims(token!).sub))) throw new TypeError('Failed to fetch')
        const response = await baseFetch(input, init)
        // A Wi-Fi sign-in page can answer 200 as well.
        if (token && response.ok && !/html/i.test(response.headers.get('content-type') ?? '')) for (const listen of listeners) listen(token)
        if (response.ok && NEW_TOKEN.test(url)) {
          const body = (await response.clone().json().catch(() => null)) as { access_token?: string; expires_in?: number } | null
          if (body?.access_token && body.expires_in) received.set(body.access_token, Date.now() + body.expires_in * 1000)
          if (body?.access_token) for (const listen of listeners) listen(body.access_token)
        }
        return response
      }
    },
  }
}
