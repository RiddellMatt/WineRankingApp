/**
 * The session auth-js saves on this phone, read and removed without waiting for
 * auth-js, which would first try to refresh an expired one (#428).
 *
 * Only `end`, the person's own sign-out, removes it here. Every other failure
 * keeps it, unless the server says the session is dead (`keepingFetch`).
 */
import type { SupabaseClient, SupportedStorage } from '@supabase/supabase-js'
import { bearerOf, claims, urlOf } from './accountGate'

interface Saved {
  access_token: string
  refresh_token: string
  /** Seconds since 1970. */
  expires_at?: number
  user?: { id?: string; is_anonymous?: boolean; email?: string; user_metadata?: Record<string, unknown> }
}

/** Whose session is saved on the phone. */
export interface SavedAccount {
  id: string | undefined
  guest: boolean
  email?: string
  displayName?: string
  /** Its access token, run out or not. */
  token: string
}

/** The server's codes (auth-js, error-codes.ts) for a session that can't come back. */
const DEAD_SESSION = new Set([
  'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_not_found', 'user_banned',
])

/** auth-js tries a renewal again for this long, then gives up until its next one. */
const GIVE_UP_MS = 30_000
/** A renewal nobody answers is dropped after this, or it would hold up every later one: auth-js runs one at a time. */
const NO_ANSWER_MS = 60_000
/** When the person may give the account up (#452): two renewals failed, a minute apart, with the server answering. */
const LEAVE_AFTER = { renewals: 2, ms: 60_000, unansweredMs: 8000 }
/** A renewal that got no answer counts only if a connection check passed this recently. */
const CHECK_HOLDS_MS = 10_000
/** The longest the next save or removal waits for one that is running: a phone's storage call may never answer. */
const TURN_MS = 5000

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The token a request would renew, or null when it isn't a refresh. */
function refreshTokenIn(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (!urlOf(input).includes('/auth/v1/token?grant_type=refresh_token')) return null
  try {
    return (JSON.parse(String(init?.body)) as { refresh_token?: string }).refresh_token ?? ''
  } catch {
    return ''
  }
}

/** Which sign-in an access token belongs to: the same through every renewal. */
function signInOf(token: string): string {
  const { session_id, sub } = claims(token)
  return session_id ?? sub ?? token
}

export function createSavedSession(storage: () => SupportedStorage, key: string) {
  /** Refresh tokens someone signed out of: never renewed again, so a refresh already on its way can't bring the account back. */
  const ended = new Set<string>()
  /** Each renewed refresh token, and the one it replaced. */
  const renewedFrom = new Map<string, string>()
  /** Guests whose account has been saved since the app opened. */
  const savedGuests = new Set<string>()
  /** Each refresh token that has been saved here, and whose it is. */
  const owners = new Map<string, string>()
  /** Refresh tokens of an account that another one's sign-in replaced. */
  const replaced = new Set<string>()
  /** Sign-ins the server called dead, or that auth-js signed out of (`signInOf`). */
  const over = new Set<string>()
  /** auth-js's saves and removals of the session, one at a time: each is judged by how the one before it ended. */
  let turn: Promise<void> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    let free = () => {}
    const before = turn
    turn = new Promise((resolve) => { free = resolve })
    return before.then(async () => {
      // Counted from when this one starts, so those behind it still go one at a time.
      const timer = setTimeout(free, TURN_MS)
      try {
        return await work()
      } finally {
        clearTimeout(timer)
        free()
      }
    })
  }
  /** Counts the changes asked of the saved login, and `wanted` is what the newest leaves there. */
  let changes = 0
  let wanted: string | null | undefined
  const put = async (phone: SupportedStorage, value: string | null) => {
    if (value === null) await phone.removeItem(key)
    else await phone.setItem(key, value)
  }
  /**
   * Saves or removes the login. One that finishes after a newer change was asked for may have landed over it, so the
   * newer one is put again: a late call never leaves an older login, or none, in a newer one's place.
   */
  async function change(phone: SupportedStorage, value: string | null): Promise<void> {
    let mine = ++changes
    const before = wanted
    wanted = value
    try {
      await put(phone, value)
    } catch (error) {
      if (mine === changes) wanted = before
      throw error
    }
    while (mine !== changes && wanted !== undefined) {
      mine = changes
      await put(phone, wanted)
    }
  }
  const isEnded = (token: string | undefined): boolean => token !== undefined && (ended.has(token) || isEnded(renewedFrom.get(token)))
  /** One for each wait below: stops it if its account was signed out. */
  const waiting = new Set<() => void>()
  /** Ends the pauses between tries. */
  const pauses = new Set<() => void>()
  /** Waiting for one more try, sent after they asked. */
  const askers = new Set<{ since: number; done: () => void }>()
  /** The account the server last said can't come back. */
  let died: SavedAccount | null = null
  /** Renewals sent since the server became reachable; null until a connection check passes, and again once one fails. */
  let sent: { at: number; failed?: number }[] | null = null
  let lastPassed = 0
  /** How the newest renewal to end went. */
  let lastFailed = false

  /** What `work` resolves to, or null once the person signs out. auth-js holds back the next sign-in until a refresh ends (#452). */
  async function untilEnded<T>(token: string, work: Promise<T>): Promise<T | null> {
    let look = () => {}
    const signedOut = new Promise<null>((resolve) => {
      look = () => { if (isEnded(token)) resolve(null) }
    })
    waiting.add(look)
    try {
      return await Promise.race([work, signedOut])
    } finally {
      waiting.delete(look)
    }
  }

  /** Waits before the next try, or until the connection comes back. */
  async function pause(token: string, ms: number): Promise<void> {
    let done = () => {}
    const over = new Promise<true>((resolve) => { done = () => resolve(true) })
    const timer = setTimeout(done, ms)
    pauses.add(done)
    await untilEnded(token, over)
    pauses.delete(done)
    clearTimeout(timer)
  }

  /**
   * Sends one renewal. Null once the person signs out. `settled` is false for an
   * answer that says nothing about the session, `retryNow` when the connection
   * came back while it waited.
   */
  async function renewOnce(token: string, send: (signal: AbortSignal) => Promise<Response>): Promise<{ response: Response; settled: boolean; retryNow?: boolean } | null> {
    const list = sent
    const entry: { at: number; failed?: number } = { at: Date.now() }
    list?.push(entry)
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const nobody = new Promise<null>((resolve) => { timer = setTimeout(resolve, NO_ANSWER_MS, null) })
    const reply = async () => {
      const response = await send(abort.signal)
      return { response, body: (await response.clone().json().catch(() => null)) as Record<string, unknown> | null }
    }
    const answer = await untilEnded(token, Promise.race([reply().catch(() => null), nobody]))
    clearTimeout(timer)
    if (isEnded(token)) {
      abort.abort()
      return null
    }
    const { response, body } = answer ?? {}
    const renewed = response?.ok && body?.access_token && body.refresh_token
    if (renewed && renewed !== token) renewedFrom.set(String(renewed), token)
    if (response && (renewed || (!response.ok && (DEAD_SESSION.has(String(body?.code)) || DEAD_SESSION.has(String(body?.error_code)))))) {
      if (sent) sent = []
      lastFailed = false
      const saved = renewed ? null : await read()
      const dead = saved?.refresh_token === token
      if (dead) over.add(signInOf(saved.access_token))
      died = dead ? await account() : null
      return { response, settled: true }
    }
    abort.abort()
    lastFailed = true
    const now = Date.now()
    if (response || now - lastPassed < CHECK_HOLDS_MS) entry.failed = now
    // The connection may have gone too, unnoticed: that says nothing about the account.
    else list?.splice(list.indexOf(entry), 1)
    return { response: json(503, { message: 'Service unavailable' }), settled: false, retryNow: sent !== null && sent !== list }
  }

  async function read(): Promise<Saved | null> {
    const raw = await storage().getItem(key)
    if (!raw) return null
    try {
      const saved = JSON.parse(raw) as Saved | null
      if (!saved?.refresh_token || !saved.access_token) return null
      if (saved.user?.id) owners.set(saved.refresh_token, saved.user.id)
      return saved
    } catch {
      // Not a session: auth-js throws it away too.
      return null
    }
  }

  const account = async (): Promise<SavedAccount | null> => {
    const saved = await read()
    if (!saved || isEnded(saved.refresh_token)) return null
    const names = saved.user?.user_metadata
    const name = names?.display_name ?? names?.full_name ?? names?.name
    return {
      id: saved.user?.id,
      guest: Boolean(saved.user?.is_anonymous),
      email: saved.user?.email || undefined,
      token: saved.access_token,
      displayName: typeof name === 'string' && name.trim() ? name.trim() : undefined,
    }
  }
  const exists = async () => (await account()) !== null

  /**
   * Whether this session is from before its guest saved their account: a saved account never becomes a guest's
   * again. A renewal or change sent before the save can end after it, and must not undo it (#931).
   */
  const fromBeforeSave = (session: { user?: Saved['user'] } | null): boolean =>
    Boolean(session?.user?.id && session.user.is_anonymous && savedGuests.has(session.user.id))

  /**
   * Whether another account has signed in since this session's. A renewal or change of the old one, sent before,
   * can end after that and must not undo it (#1161). auth-js looks for this only for a renewal, and only before it
   * starts to save; for a change (`updateUser`) it doesn't look at all.
   */
  const fromBeforeSignIn = (token: string | undefined): boolean =>
    token !== undefined && (replaced.has(token) || fromBeforeSignIn(renewedFrom.get(token)))

  /** Whether this session may no longer be saved, or open the app. */
  const isReplaced = (session: { refresh_token: string; user?: Saved['user'] } | null): boolean =>
    fromBeforeSave(session) || fromBeforeSignIn(session?.refresh_token)

  async function save(phone: SupportedStorage, value: string): Promise<void> {
    const session = JSON.parse(value) as Saved | null
    // An answer that comes after a sign-out must not save that login again.
    if (isReplaced(session) || isEnded(session?.refresh_token)) return
    const id = session?.user?.id
    // Noted before it is written: on a phone that takes a moment.
    const older = id ? [...owners].flatMap(([token, owner]) => (owner !== id && !replaced.has(token) ? token : [])) : []
    const savesGuest = id !== undefined && !session?.user?.is_anonymous && !savedGuests.has(id)
    for (const token of older) replaced.add(token)
    if (savesGuest) savedGuests.add(id)
    if (session && id) owners.set(session.refresh_token, id)
    try {
      await change(phone, value)
    } catch (error) {
      // The account from before is still the saved one, so it goes on.
      for (const token of older) replaced.delete(token)
      if (savesGuest) savedGuests.delete(id)
      throw error
    }
  }

  /**
   * auth-js removes whatever is saved when it hears that a session is dead, even if that answer was for an older
   * login and another is saved by now (#1161). So only a saved login that is itself over goes, or one auth-js can't use.
   */
  async function removeIfOver(phone: SupportedStorage): Promise<void> {
    const seen = changes
    const saved = await read()
    // Read too late to speak for what is there now.
    if (seen !== changes) return
    if (saved?.expires_at !== undefined && !isEnded(saved.refresh_token) && !over.has(signInOf(saved.access_token))) return
    await change(phone, null)
  }

  /** Notes which sign-in a request ends, or its answer calls dead. */
  async function noteEnd(input: RequestInfo | URL, init: RequestInit | undefined, send: typeof fetch): Promise<Response> {
    const path = /\/auth\/v1\/(user|logout)(\?|$)/.exec(urlOf(input))?.[1]
    const token = path ? bearerOf(input, init) : null
    if (token && path === 'logout') over.add(signInOf(token))
    const response = await send(input, init)
    if (token && !response.ok) {
      const body = (await response.clone().json().catch(() => null)) as { code?: unknown; error_code?: unknown } | null
      if (body?.code === 'session_not_found' || body?.error_code === 'session_not_found') over.add(signInOf(token))
    }
    return response
  }

  return {
    isReplaced,

    /** The storage for auth-js, which never lets a replaced session back in, or an old one's end remove a newer login. */
    keepingStorage: (phone: SupportedStorage): SupportedStorage => ({
      getItem: (name) => phone.getItem(name),
      removeItem: (name) => (name === key ? inTurn(() => removeIfOver(phone)) : phone.removeItem(name)),
      setItem: (name, value) => (name === key ? inTurn(() => save(phone, value)) : phone.setItem(name, value)),
    }),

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
     * keeps the session.
     *
     * The tries in between happen here, on auth-js's own schedule, because its
     * pauses can't be ended: these end when the person signs out, so the next
     * account opens, or when the connection returns, so this one does (#452).
     * One renewal at a time: each waits for the one before it.
     */
    keepingFetch(baseFetch: typeof fetch): typeof fetch {
      return async (input, init) => {
        const token = refreshTokenIn(input, init)
        if (token === null) return noteEnd(input, init, baseFetch)
        const started = Date.now()
        for (let tries = 0; !isEnded(token); tries++) {
          const sentAt = Date.now()
          const answer = await renewOnce(token, (signal) => baseFetch(input, { ...init, signal }))
          if (!answer) break
          let askedAgain = false
          for (const asker of askers) {
            if (sentAt >= asker.since) asker.done()
            else askedAgain = true
          }
          const left = started + GIVE_UP_MS - Date.now()
          // Returned any sooner, auth-js would start tries of its own.
          if (answer.settled || left <= 0) return answer.response
          if (!answer.retryNow && !askedAgain) await pause(token, Math.min(200 * 2 ** tries, left))
        }
        return json(400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', message: 'Signed out' })
      }
    },

    /** A connection check ended: whether the server answered it. */
    heardFromServer(answered: boolean): void {
      if (!answered) {
        sent = null
        return
      }
      lastPassed = Date.now()
      if (sent?.length) return
      sent = []
      for (const next of [...pauses]) next()
    },

    /** Sends a renewal that is already waiting between tries at once. Resolves when one sent from now on has its answer. */
    tryNow(): Promise<void> {
      return new Promise((resolve) => {
        const asker = { since: Date.now(), done: () => { askers.delete(asker); resolve() } }
        askers.add(asker)
        for (const next of [...pauses]) next()
      })
    },

    /** Whether the newest renewal to end got no usable answer. */
    lastFailed: () => lastFailed,

    /** Whose session the server said is dead, if that was its last word. */
    whoDied: () => died,

    /** True once the server can be reached but no renewal has been sent since: an older failure says nothing now. */
    untried: () => sent?.length === 0,

    /**
     * Whether the person may give the saved account up: renewals sent since the
     * server became reachable keep failing. Ask right after a check has passed.
     */
    wontRenew(): boolean {
      const now = Date.now()
      const failed = (sent ?? []).flatMap(({ at, failed }) => failed ?? (now - at >= LEAVE_AFTER.unansweredMs ? now : []))
      return failed.length >= LEAVE_AFTER.renewals && Math.max(...failed) - sent![0].at >= LEAVE_AFTER.ms
    },

    /**
     * Signs out. Resolves as soon as the session is off the phone, whatever the
     * connection. Then, in the background, auth-js is told and the server ends
     * the account's sessions, if it can be reached. `spare` makes a client that
     * saves nothing, for that last request. `everywhere` also ends the account's
     * sessions on other phones.
     */
    async end(auth: SupabaseClient['auth'], spare: () => SupabaseClient['auth'], everywhere = true): Promise<void> {
      const saved = await read()
      if (saved) ended.add(saved.refresh_token)
      sent = null
      lastFailed = false
      for (const look of waiting) look()
      await change(storage(), null)

      const tellAuth = async () => {
        await auth.initialize()
        // Someone has signed in since.
        if (await exists()) return
        // Again, for a refresh that was being saved during the first. With nothing saved, auth-js sends nothing.
        await change(storage(), null)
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
        if (token) await server.admin.signOut(token, !everywhere || (await exists()) ? 'local' : 'global')
      }
      for (const tell of [tellAuth, tellServer]) tell().catch((err) => console.warn('Signed out on this phone only:', err))
    },
  }
}
