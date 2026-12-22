import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import {
  createWayIn, isUnreachable, RECHECK_MS, watchConnection, wayInNoticeText, type WayInDeps, type WayInResult,
} from '../src/lib/authWayIn.ts'
import { createSavedSession } from '../src/lib/savedSession.ts'
import {
  COULD_NOT_REACH, friendlyAuthError, friendlyEmailAuthError, friendlyGuestError, friendlySupabaseConfigError, GUEST_FAILED, verifySupabaseConnection,
} from '../src/lib/supabaseConfig.ts'

const URL_ = 'https://fakeproj.supabase.co'
const OK: WayInResult = { status: 'ok' }

/** A way in with everything working and nothing saved, unless told otherwise. */
function wayIn(deps: Partial<WayInDeps> = {}) {
  const starts: string[] = []
  const it = createWayIn({
    check: async () => null,
    onRefused: (code) => `refused ${code}`,
    hasSavedSession: async () => false,
    getSession: async () => ({ data: { session: null } }),
    onRestored: () => {},
    timeoutMs: 20,
    ...deps,
  })
  const start = async () => (starts.push('start'), OK)
  return { it, starts, tap: (signedIn = false) => it.enter(start, { signedIn }) }
}

/** Runs `run` with every request answered by `answer`. */
async function withFetch<T>(answer: typeof fetch, run: () => Promise<T>): Promise<T> {
  const fetchMock = mock.method(globalThis, 'fetch', answer)
  try {
    return await run()
  } finally {
    fetchMock.mock.restore()
  }
}

test("everything but Supabase refusing the key counts as can't reach (#428)", async () => {
  const code = (answer: typeof fetch) => withFetch(answer, () => verifySupabaseConnection(URL_, 'eyJ', 20))
  const status = (value: number) => code(async () => new Response('{}', { status: value }))
  assert.ok(isUnreachable(await code(async () => { throw new TypeError('Load failed') })))
  // Never answers: only the timeout ends it.
  assert.ok(isUnreachable(await code((_, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted')))))))
  for (const value of [429, 500, 502, 503, 504, 522]) assert.ok(isUnreachable(await status(value)), String(value))
  // A proxy or firewall answering in Supabase's place, as a page or as JSON.
  for (const value of [401, 403, 404]) {
    assert.ok(isUnreachable(await status(value)), `${value} {}`)
    assert.ok(isUnreachable(await code(async () => new Response('<html>Blocked</html>', { status: value }))), `${value} page`)
    assert.ok(isUnreachable(await code(async () => Response.json({ message: 'blocked by network policy' }, { status: value }))), `${value} JSON`)
  }
  assert.equal(await status(200), null)
  for (const message of ['Invalid API key', 'No API key found in request', 'Legacy API keys are disabled', 'Invalid authentication credentials']) {
    assert.equal(await code(async () => Response.json({ message }, { status: 401 })), 'invalid_api_key', message)
  }
  assert.equal(isUnreachable('invalid_api_key'), false)
  assert.equal(isUnreachable(null), false)
})

test('being out of reach never becomes the lasting red message; a bad key still does (#428)', () => {
  for (const code of ['network_error', 'http_503', 'http_429', 'http_403', 'http_404', null]) assert.equal(friendlySupabaseConfigError(code), null)
  assert.match(friendlySupabaseConfigError('invalid_api_key')!, /Invalid Supabase API key/)
  assert.match(friendlySupabaseConfigError('placeholder')!, /placeholder/)
})

test("the browser's own words never reach the screen (#428)", () => {
  for (const raw of ['Load failed', 'TypeError: Failed to fetch', 'NetworkError when attempting to fetch resource.', 'The network connection was lost.', 'The Internet connection appears to be offline.']) {
    assert.equal(friendlyAuthError(raw), COULD_NOT_REACH)
    assert.equal(friendlyEmailAuthError(raw), COULD_NOT_REACH)
    assert.equal(friendlyGuestError(raw), GUEST_FAILED)
  }
  assert.equal(friendlyGuestError('Database error creating anonymous user'), GUEST_FAILED)
  assert.match(friendlyGuestError('Anonymous sign-ins are disabled'), /isn't available right now/)
  assert.match(friendlyGuestError('Invalid API key'), /Invalid Supabase API key/)
})

test('the notices say what the spec says (#428)', () => {
  assert.equal(wayInNoticeText('offline', false), 'You need a connection to sign in or try Decanti. Try again when you have signal.')
  assert.equal(wayInNoticeText('offline', true), 'Saving your account needs a connection. Try again when you have signal.')
  // #452's wording took the place of "Reconnecting to your account. This can take a minute."
  assert.equal(wayInNoticeText('reconnecting', false, true), "Your guest wines are still here. They'll open once we reconnect, which can take a minute.")
  assert.equal(wayInNoticeText('reconnecting', false, false), "You're still signed in. Your cellar will open once we reconnect, which can take a minute.")
  assert.equal(wayInNoticeText('left', false), "You've left that account. Sign in or try Decanti.")
})

test('nothing starts while offline, and each tap checks afresh (#428)', async () => {
  let code: string | null = 'network_error'
  const { tap, starts } = wayIn({ check: async () => code })
  assert.deepEqual(await tap(), { status: 'offline' })
  assert.deepEqual(starts, [])
  code = 'invalid_api_key'
  assert.deepEqual(await tap(), { status: 'error', message: 'refused invalid_api_key' })
  assert.deepEqual(starts, [])
  code = null
  assert.deepEqual(await tap(), OK)
  assert.deepEqual(starts, ['start'])
})

test('ten taps start one sign-up, during the check and during the sign-up (#428)', async () => {
  let checks = 0
  const { it } = wayIn({ check: async () => (checks++, null) })
  let signUps = 0
  let finish = () => {}
  const start = () => new Promise<WayInResult>((resolve) => {
    signUps++
    finish = () => resolve(OK)
  })
  const taps = Array.from({ length: 5 }, () => it.enter(start, { signedIn: false }))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(signUps, 1)
  taps.push(...Array.from({ length: 5 }, () => it.enter(start, { signedIn: false })))
  finish()
  assert.deepEqual(await Promise.all(taps), Array(10).fill(OK))
  assert.deepEqual([checks, signUps], [1, 1])
})

test('a guest saving the account is not sent back to the one already open (#428)', async () => {
  const { tap, starts } = wayIn({ hasSavedSession: async () => true, getSession: async () => assert.fail('no restore') })
  assert.deepEqual(await tap(true), OK)
  assert.deepEqual(starts, ['start'])
})

test('storage that cannot be read starts nothing new (#428)', async () => {
  const { tap, starts } = wayIn({ hasSavedSession: async () => { throw new Error('storage') } })
  await assert.rejects(tap(), /storage/)
  assert.deepEqual(starts, [])
})

const DEAD = () => Response.json({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }, { status: 400 })

/** The real auth client over a fake server, with an expired session saved. */
function savedAccount(answer: () => Response) {
  let ended = false
  let finish = () => {}
  const finished = new Promise<Response>((resolve) => { finish = () => resolve(DEAD()) })
  const key = 'sb-fakeproj-auth-token'
  const user = { id: 'guest-1', aud: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: '' }
  const session = (expiresIn: number, refresh_token: string) => ({
    access_token: 'e30.e30.x', refresh_token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user,
  })
  const store = new Map([[key, JSON.stringify(session(-3600, 'old'))]])
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
  const savedSession = createSavedSession(() => storage, key)
  const { auth } = createClient(URL_, 'eyJ', {
    auth: { storage, storageKey: key, autoRefreshToken: false },
    global: { fetch: savedSession.keepingFetch(async () => (ended ? DEAD() : Promise.race([answer(), finished]))) },
  })
  const restored: string[] = []
  const saved = () => (store.has(key) ? (JSON.parse(store.get(key)!) as { refresh_token: string }).refresh_token : null)
  const way = wayIn({ hasSavedSession: savedSession.exists, getSession: () => auth.getSession(), onRestored: (s) => restored.push(s.user.id), timeoutMs: 200 })
  /** Stops auth-js retrying, which would hold the test open for half a minute. */
  const end = () => {
    ended = true
    finish()
  }
  return { ...way, saved, restored, end, fresh: () => Response.json(session(3600, 'new')) }
}

test('a saved account is put back, and nothing new starts (#428)', async () => {
  const account = savedAccount(() => account.fresh())
  assert.deepEqual(await account.tap(), OK)
  assert.deepEqual([account.restored, account.starts, account.saved()], [['guest-1'], [], 'new'])
})

test('a saved account the server cannot vouch for yet is kept, and nothing new starts (#428)', async () => {
  const answers: Record<string, () => Response> = {
    'no answer': () => { throw new TypeError('Load failed') },
    503: () => new Response('{}', { status: 503 }),
    429: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
    'a proxy page': () => new Response('<html>', { status: 403 }),
    'a JSON refusal about something else': () => Response.json({ message: 'blocked by network policy' }, { status: 403 }),
    'a 400 without a code': () => Response.json({ message: 'Bad request' }, { status: 400 }),
    'a 409 about two refreshes at once': () => Response.json({ code: 'conflict', message: 'Too many concurrent token refresh requests' }, { status: 409 }),
    'a 200 without a session': () => Response.json({}),
  }
  for (const [name, answer] of Object.entries(answers)) {
    const account = savedAccount(answer)
    assert.deepEqual(await account.tap(), { status: 'reconnecting' }, name)
    assert.deepEqual([account.starts, account.saved(), await account.it.recheck('reconnecting')], [[], 'old', false], name)
    account.end()
  }
})

test('a session the server calls dead lets the same tap carry on (#428)', async () => {
  const dead: Array<() => Response> = [
    DEAD,
    () => Response.json({ code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }, { status: 400 }),
    () => Response.json({ code: 'session_not_found', message: 'Session not found' }, { status: 403 }),
  ]
  for (const answer of dead) {
    const account = savedAccount(answer)
    assert.deepEqual(await account.tap(), OK)
    assert.deepEqual([account.starts, account.saved(), account.restored], [['start'], null, []])
  }
})

test('an email form waits for the saved account through every answer that is not about it, and never for good (#452)', async () => {
  const answers: Record<string, () => Response | Promise<Response>> = {
    'no answer': () => { throw new TypeError('Load failed') },
    'an answer that never comes': () => new Promise(() => {}),
    503: () => new Response('{}', { status: 503 }),
    429: () => Response.json({ message: 'Too many requests' }, { status: 429 }),
    'a proxy page': () => new Response('<html>', { status: 403 }),
    'a code nobody knows': () => Response.json({ code: 'something_new' }, { status: 400 }),
  }
  for (const [name, answer] of Object.entries(answers)) {
    const account = savedAccount(answer as () => Response)
    const start = Date.now()
    assert.deepEqual(await account.it.beforeEmail(), { status: 'reconnecting' }, name)
    assert.ok(Date.now() - start < 1000, `${name}: gives up waiting`)
    assert.equal(account.saved(), 'old', name)
    account.end()
  }
})

test('an email form gives way to a restored account, a refused key or no connection, and goes ahead only without one (#452)', async () => {
  const back = savedAccount(() => back.fresh())
  assert.deepEqual([await back.it.beforeEmail(), back.restored, back.saved()], [OK, ['guest-1'], 'new'])
  const dead = savedAccount(DEAD)
  assert.deepEqual([await dead.it.beforeEmail(), dead.restored, dead.saved()], [null, [], null])
  const saved = { hasSavedSession: async () => true, getSession: async () => assert.fail('no restore') }
  assert.deepEqual(await wayIn({ ...saved, check: async () => 'network_error' }).it.beforeEmail(), { status: 'reconnecting' })
  assert.deepEqual(await wayIn({ ...saved, check: async () => 'invalid_api_key' }).it.beforeEmail(), { status: 'error', message: 'refused invalid_api_key' })
  assert.equal(await wayIn({ check: async () => assert.fail('no check without a saved account') }).it.beforeEmail(), null)
})

test('rechecking never starts anything (#428)', async () => {
  let code: string | null = 'http_503'
  const { it, starts } = wayIn({ check: async () => code })
  assert.equal(await it.recheck('offline'), false)
  code = null
  assert.equal(await it.recheck('offline'), true)
  assert.deepEqual(starts, [])
})

test('the recheck runs on online, in the foreground and every 5s, and stops once cleared or closed (#428)', async () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const shell = new EventTarget()
  Object.assign(globalThis, { document: page, window: shell })
  mock.timers.enable({ apis: ['setInterval'] })
  const settled = () => new Promise((resolve) => setImmediate(resolve))
  try {
    let looks = 0
    let back = false
    let cleared = 0
    watchConnection(async () => (looks++, back), () => cleared++)
    mock.timers.tick(RECHECK_MS)
    shell.dispatchEvent(new Event('online'))
    page.dispatchEvent(new Event('visibilitychange'))
    assert.equal(looks, 3)
    page.visibilityState = 'hidden'
    mock.timers.tick(RECHECK_MS)
    assert.equal(looks, 3, 'not in the background')
    page.visibilityState = 'visible'
    back = true
    mock.timers.tick(RECHECK_MS)
    await settled()
    assert.deepEqual([looks, cleared], [4, 1])
    mock.timers.tick(RECHECK_MS * 3)
    shell.dispatchEvent(new Event('online'))
    await settled()
    assert.deepEqual([looks, cleared], [4, 1], 'stopped once cleared')

    const close = watchConnection(async () => (looks++, true), () => cleared++)
    shell.dispatchEvent(new Event('online'))
    close()
    mock.timers.tick(RECHECK_MS)
    await settled()
    assert.deepEqual([looks, cleared], [5, 1], 'a check still out when the screen closes changes nothing')
  } finally {
    mock.timers.reset()
  }
})
