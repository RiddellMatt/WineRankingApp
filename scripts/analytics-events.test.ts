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

// signed_up with app_env = release is the 500-user target (#393).
const NOW = Date.parse('2026-12-21T16:44:00Z')
const minutesAgo = (m: number) => new Date(NOW - m * 60 * 1000).toISOString()

test('a brand-new account records signed_up', () => {
  const kind = analytics.accountEventKind({
    userId: 'u1',
    createdAt: minutesAgo(0.5),
    now: NOW,
    signedUpUser: null,
    lastUser: null,
  })
  assert.equal(kind, 'signed_up')
})

test('signed_up is recorded once per account on a device, even if the session restarts', () => {
  const kind = analytics.accountEventKind({
    userId: 'u1',
    createdAt: minutesAgo(3),
    now: NOW,
    signedUpUser: 'u1',
    lastUser: 'u1',
  })
  assert.equal(kind, null)
})

test('a second new account on the same device still records signed_up', () => {
  const kind = analytics.accountEventKind({
    userId: 'u2',
    createdAt: minutesAgo(1),
    now: NOW,
    signedUpUser: 'u1',
    lastUser: 'u1',
  })
  assert.equal(kind, 'signed_up')
})

test('an existing account signing in on a new device records signed_in, not signed_up', () => {
  const kind = analytics.accountEventKind({
    userId: 'u1',
    createdAt: minutesAgo(60 * 24),
    now: NOW,
    signedUpUser: null,
    lastUser: null,
  })
  assert.equal(kind, 'signed_in')
})

test('an account older than the window is not counted as a sign-up', () => {
  const kind = analytics.accountEventKind({
    userId: 'u1',
    createdAt: minutesAgo(11),
    now: NOW,
    signedUpUser: null,
    lastUser: null,
  })
  assert.equal(kind, 'signed_in')
})

test('a session restore for the same account records nothing', () => {
  const kind = analytics.accountEventKind({
    userId: 'u1',
    createdAt: minutesAgo(60 * 24),
    now: NOW,
    signedUpUser: null,
    lastUser: 'u1',
  })
  assert.equal(kind, null)
})

test('a missing or unreadable created_at falls back to signed_in', () => {
  for (const createdAt of [undefined, 'not a date']) {
    const kind = analytics.accountEventKind({
      userId: 'u1',
      createdAt,
      now: NOW,
      signedUpUser: null,
      lastUser: null,
    })
    assert.equal(kind, 'signed_in')
  }
})
