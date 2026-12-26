import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const push = await server.ssrLoadModule('/src/lib/pushNotifications.ts')
const analytics = await server.ssrLoadModule('/src/lib/analytics.ts')

test.after(async () => {
  await server.close()
})

test('push_opened kind comes from the push payload', () => {
  assert.equal(push.pushKind({ kind: 'reaction', deepLink: 'com.northline.decanti://friends/feed' }), 'reaction')
  assert.equal(push.pushKind({ kind: 'trial_reminder' }), 'trial_reminder')
})

test('push_opened kind falls back to the link for pushes sent before kinds existed', () => {
  assert.equal(push.pushKind({ deepLink: 'com.northline.decanti://friends/feed' }), 'friends')
  assert.equal(push.pushKind({}), 'unknown')
  assert.equal(push.pushKind(undefined), 'unknown')
})

// signed_up with app_env = release is the 500-user target (#393, #396).
// The server's claim_signup_event decides who sends it; the phone's clock is
// not an input any more.

type Claim = 'won' | 'lost' | 'error'
const decide = (claim: Claim, lastUser: string | null = null, legacySignedUpUser: string | null = null) =>
  analytics.accountEvent({ userId: 'u1', claim, lastUser, legacySignedUpUser })

test('a new, unclaimed account that wins the claim sends signed_up', () => {
  assert.deepEqual(decide('won'), { event: 'signed_up', remember: true })
})

test('an already-claimed account sends signed_in only when new to this device', () => {
  assert.deepEqual(decide('lost', null), { event: 'signed_in', remember: true })
  assert.deepEqual(decide('lost', 'u2'), { event: 'signed_in', remember: true })
  assert.deepEqual(decide('lost', 'u1'), { event: null, remember: true })
})

test('a failed claim sends nothing and does not mark the device as done', () => {
  for (const lastUser of [null, 'u1']) {
    assert.deepEqual(decide('error', lastUser), { event: null, remember: false })
  }
})

test('a device that already sent signed_up under the old 10-minute rule does not send it again', () => {
  assert.deepEqual(decide('won', 'u1', 'u1'), { event: null, remember: true })
  // The legacy flag for another account does not block this one.
  assert.deepEqual(decide('won', 'u2', 'u2'), { event: 'signed_up', remember: true })
})

test('the decision takes no clock or account age, so skew and the old 10-minute boundary cannot change it', () => {
  const NOW = Date.parse('2026-12-21T16:44:00Z')
  const minute = 60 * 1000
  const results = new Set<string>()
  for (const offset of [-3 * 60 * minute, 0, 3 * 60 * minute]) {
    for (const ageMs of [9 * minute + 59_000, 10 * minute, 10 * minute + 60_000]) {
      const input = {
        userId: 'u1',
        claim: 'won' as const,
        lastUser: null,
        legacySignedUpUser: null,
        // Extra fields an old caller might pass are ignored.
        now: NOW + offset,
        createdAt: new Date(NOW - ageMs).toISOString(),
      }
      results.add(JSON.stringify(analytics.accountEvent(input)))
    }
  }
  assert.deepEqual([...results], [JSON.stringify({ event: 'signed_up', remember: true })])
  assert.equal('accountEventKind' in analytics, false)
  assert.equal('SIGNED_UP_WINDOW_MS' in analytics, false)
})

// Device-level scenarios: one fake server (the profiles flag), one storage per device.

function makeStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}

function useDevice(storage: Storage) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true })
}

/** Mirrors claim_signup_event: true once per account, false after; offline rejects. */
function makeServer() {
  const claimed = new Set<string>()
  let offline = false
  let calls = 0
  return {
    claimFor(userId: string) {
      return async (): Promise<boolean | null> => {
        calls += 1
        if (offline) throw new Error('Failed to fetch')
        if (claimed.has(userId)) return false
        claimed.add(userId)
        return true
      }
    },
    setOffline(value: boolean) {
      offline = value
    },
    markExisting(userId: string) {
      claimed.add(userId)
    },
    get calls() {
      return calls
    },
  }
}

type Sent = { name: string; props?: unknown }

async function session(server: ReturnType<typeof makeServer>, userId: string, sent: Sent[]) {
  return analytics.recordAccountEvent({
    userId,
    method: 'email',
    referred: true,
    claimSignup: server.claimFor(userId),
    send: (event: Sent) => sent.push(event),
  })
}

test('two devices sign in to one new account: only the first sends signed_up', async () => {
  const server = makeServer()
  const phone = makeStorage()
  const laptop = makeStorage()
  const sent: Sent[] = []
  useDevice(phone)
  assert.equal(await session(server, 'new1', sent), 'signed_up')
  useDevice(laptop)
  assert.equal(await session(server, 'new1', sent), 'signed_in')
  assert.deepEqual(sent, [
    { name: 'signed_up', props: { method: 'email', referred: true } },
    { name: 'signed_in', props: { method: 'email' } },
  ])
})

test('signing out and back in right after sign-up sends no second signed_up', async () => {
  const server = makeServer()
  const phone = makeStorage()
  const sent: Sent[] = []
  useDevice(phone)
  await session(server, 'new2', sent)
  analytics.resetAnalyticsUser()
  assert.equal(phone.getItem('decanti.analyticsLastUser'), null)
  await session(server, 'new2', sent)
  assert.deepEqual(
    sent.map((e) => e.name),
    ['signed_up', 'signed_in'],
  )
})

test('a first session long after sign-up still sends signed_up (the server, not the clock, decides)', async () => {
  // The server stub has no notion of time; the 7-day guard lives in SQL and is covered below.
  const server = makeServer()
  const sent: Sent[] = []
  useDevice(makeStorage())
  assert.equal(await session(server, 'late1', sent), 'signed_up')
})

test('an existing account after the migration sends signed_in on a new device and nothing on restore', async () => {
  const server = makeServer()
  server.markExisting('old1')
  const phone = makeStorage()
  const sent: Sent[] = []
  useDevice(phone)
  assert.equal(await session(server, 'old1', sent), 'signed_in')
  assert.equal(await session(server, 'old1', sent), null)
  assert.deepEqual(sent.map((e) => e.name), ['signed_in'])
})

test('offline at first launch: no event, no error, and the next online session sends signed_up once', async () => {
  const server = makeServer()
  const phone = makeStorage()
  const sent: Sent[] = []
  useDevice(phone)
  server.setOffline(true)
  assert.equal(await session(server, 'new3', sent), null)
  assert.equal(phone.getItem('decanti.analyticsLastUser'), null)
  assert.equal(phone.getItem('decanti.analyticsClaimedUser'), null)
  server.setOffline(false)
  assert.equal(await session(server, 'new3', sent), 'signed_up')
  assert.equal(await session(server, 'new3', sent), null)
  assert.deepEqual(sent.map((e) => e.name), ['signed_up'])
})

test('no profile row yet (claim returns null) is a failure that retries', async () => {
  const sent: Sent[] = []
  useDevice(makeStorage())
  let answer: boolean | null = null
  const claim = async () => answer
  const run = () =>
    analytics.recordAccountEvent({ userId: 'new4', method: 'google', referred: false, claimSignup: claim, send: (e: Sent) => sent.push(e) })
  assert.equal(await run(), null)
  answer = true
  assert.equal(await run(), 'signed_up')
  assert.deepEqual(sent, [{ name: 'signed_up', props: { method: 'google', referred: false } }])
})

test('two session changes at once share one claim request and send one event', async () => {
  const server = makeServer()
  const sent: Sent[] = []
  useDevice(makeStorage())
  const before = server.calls
  const results = await Promise.all([session(server, 'new5', sent), session(server, 'new5', sent)])
  assert.equal(server.calls - before, 1)
  assert.deepEqual(results.sort(), ['signed_up', null].sort())
  assert.deepEqual(sent.map((e) => e.name), ['signed_up'])
})

test('a device upgraded from an older build that already sent signed_up does not send it again', async () => {
  const server = makeServer()
  const phone = makeStorage()
  phone.setItem('decanti.analyticsSignedUp', 'up1')
  phone.setItem('decanti.analyticsLastUser', 'up1')
  const sent: Sent[] = []
  useDevice(phone)
  assert.equal(await session(server, 'up1', sent), null)
  assert.deepEqual(sent, [])
})

test('a claim that resolves after sign-out sends nothing and leaves the device keys alone', async () => {
  const phone = makeStorage()
  useDevice(phone)
  let current = true
  let release: (v: boolean) => void = () => {}
  const claim = () => new Promise<boolean>((resolve) => { release = resolve })
  const sent: Sent[] = []
  const pending = analytics.recordAccountEvent({
    userId: 'late1',
    method: 'email',
    referred: false,
    claimSignup: claim,
    send: (e: Sent) => sent.push(e),
    isCurrent: () => current,
  })
  current = false // signed out (or switched to someone else) while the request was in flight
  release(true)
  assert.equal(await pending, null)
  assert.deepEqual(sent, [])
  assert.equal(phone.getItem('decanti.analyticsLastUser'), null)
  assert.equal(phone.getItem('decanti.analyticsClaimedUser'), null)
})

test('a guest (anonymous) account claims once and sends signed_up with method anonymous', async () => {
  const server = makeServer()
  const sent: Sent[] = []
  useDevice(makeStorage())
  const before = server.calls
  const run = () =>
    analytics.recordAccountEvent({
      userId: 'guest1',
      method: 'anonymous',
      referred: false,
      claimSignup: server.claimFor('guest1'),
      send: (e: Sent) => sent.push(e),
    })
  assert.equal(await run(), 'signed_up')
  assert.equal(server.calls - before, 1)
  assert.deepEqual(sent, [{ name: 'signed_up', props: { method: 'anonymous', referred: false } }])
})

// Test accounts are tagged on the device so the launch dashboard's test filter
// drops them from the 500-user target (#397). Only a boolean leaves the phone.

test('testdecanti addresses are test accounts, in any letter case', () => {
  for (const email of ['testdecanti@gmail.com', 'testdecanti+tf1@gmail.com', 'TestDecanti+X@Gmail.com', 'testdecanti+free@gmail.com', 'TestDecanti.1@gmail.com']) {
    assert.equal(analytics.isTestAccountEmail(email), true, email)
  }
})

test('other addresses, no email and guests are not test accounts', () => {
  for (const email of [
    'testdecanti@gmail.com.evil.com',
    'mytestdecanti@gmail.com',
    'testdecanti+a@other.com',
    'testdecanti+a@gmail.com@gmail.com',
    'testdecantix@gmail.com',
    'testdecanti.smith@gmail.com',
    'testdecanti.@gmail.com',
    'someone@gmail.com',
    '',
    null,
    undefined,
  ]) {
    assert.equal(analytics.isTestAccountEmail(email), false, String(email))
  }
})

test('identify sends $internal_or_test_user only for test accounts, and never the email', () => {
  assert.deepEqual(analytics.identifyProperties({ email: 'testdecanti+tf1@gmail.com' }), {
    $internal_or_test_user: true,
  })
  assert.deepEqual(analytics.identifyProperties({ pro: true, email: 'testdecanti@gmail.com' }), {
    pro: true,
    $internal_or_test_user: true,
  })
  // Everyone else: exactly what was sent before #397.
  assert.equal(analytics.identifyProperties({ email: 'someone@gmail.com' }), undefined)
  assert.equal(analytics.identifyProperties({}), undefined)
  assert.equal(analytics.identifyProperties({ email: null }), undefined)
  assert.deepEqual(analytics.identifyProperties({ pro: false, email: 'someone@gmail.com' }), { pro: false })
  for (const email of ['testdecanti+tf1@gmail.com', 'someone@gmail.com']) {
    const sent = JSON.stringify(analytics.identifyProperties({ pro: true, email }) ?? {})
    assert.equal(sent.includes('@'), false)
    assert.equal(sent.toLowerCase().includes('testdecanti'), false)
  }
})

test('identifying a test account with analytics unconfigured sends nothing and does not throw', () => {
  useDevice(makeStorage())
  assert.equal(analytics.isAnalyticsConfigured(), false)
  assert.doesNotThrow(() => analytics.identifyUser('u-test', { email: 'testdecanti+tf1@gmail.com' }))
  analytics.resetAnalyticsUser()
})

test('signing out keeps the build labels, so a sign-up right after it still counts as a release (#393)', () => {
  let registered: Record<string, string> = { platform: 'ios', app_env: 'release', left_over: 'old account' }
  const ph = {
    // posthog-js clears everything set with register() here.
    reset: () => {
      registered = {}
    },
    register: (labels: Record<string, string>) => {
      registered = { ...registered, ...labels }
    },
  }
  analytics.resetKeepingLabels(ph as never, { platform: 'ios', app_env: 'release', app_version: '1.0' })
  assert.deepEqual(registered, { platform: 'ios', app_env: 'release', app_version: '1.0' })
})
