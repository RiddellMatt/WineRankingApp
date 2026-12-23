/**
 * Nothing goes to an account's data without that account's own token, and only
 * while it still holds (#452). When a renewal fails, supabase-js quietly falls
 * back to the public key, and a function call can carry a token that ran out:
 * both are stopped here, in the one place every request passes through, and
 * look like a lost connection to whoever sent them, so a change stays queued.
 */

/** A token this close to its end could run out on the way. */
const MARGIN_MS = 5000

const ACCOUNT_DATA = /\/(rest|storage|functions)\/v1\/|\/auth\/v1\/user(\/|\?|$)/
const NEW_TOKEN = /\/auth\/v1\/(token|signup|verify)(\?|$)/

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

function bearerOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined))
  return /^bearer (.+)$/i.exec(headers.get('authorization') ?? '')?.[1] ?? null
}

/** When a token runs out by its own word, in ms. 0 when it doesn't say. */
function endOf(token: string): number {
  try {
    const body = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')
    return Number((JSON.parse(atob(body)) as { exp?: number }).exp ?? 0) * 1000
  } catch {
    return 0
  }
}

export function createAccountGate(publicKey: string) {
  /** Tokens received since the app opened, by this phone's clock, which may not agree with the server's. */
  const received = new Map<string, number>()

  const holds = (token: string | null | undefined): boolean =>
    Boolean(token) && token !== publicKey && (received.get(token!) ?? endOf(token!)) - Date.now() > MARGIN_MS

  return {
    /** Whether this token may still be used. */
    holds,

    guard(baseFetch: typeof fetch): typeof fetch {
      return async (input, init) => {
        const url = urlOf(input)
        if (ACCOUNT_DATA.test(url) && !holds(bearerOf(input, init))) throw new TypeError('Failed to fetch')
        const response = await baseFetch(input, init)
        if (response.ok && NEW_TOKEN.test(url)) {
          const body = (await response.clone().json().catch(() => null)) as { access_token?: string; expires_in?: number } | null
          if (body?.access_token && body.expires_in) received.set(body.access_token, Date.now() + body.expires_in * 1000)
        }
        return response
      }
    },
  }
}
