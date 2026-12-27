// Who is shown the way to link a purchase the server missed, and how often the app asks by itself (#603).
import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { isUnlinked, mayCheckLink, LINK_CHECK_EVERY_MS } = (await vite.ssrLoadModule('/src/lib/proLink.ts')) as typeof import('../src/lib/proLink.ts')
after(() => vite.close())

const NOW = Date.UTC(2026, 11, 27)
const missed = { accountId: 'a', refused: { userId: 'a', bought: false }, pro: true, profile: { isPro: true, proUntil: null } }

test('a member the server refused is unlinked, with or without a profile read', () => {
  assert.equal(isUnlinked(missed, NOW), true)
  assert.equal(isUnlinked({ ...missed, profile: null }, NOW), true)
})

test('nobody else is: free, guest or signed out, linked, another account, or Pro from invites', () => {
  assert.equal(isUnlinked({ ...missed, pro: false }, NOW), false)
  assert.equal(isUnlinked({ ...missed, accountId: null, refused: null }, NOW), false)
  assert.equal(isUnlinked({ ...missed, refused: null }, NOW), false)
  assert.equal(isUnlinked({ ...missed, refused: { userId: 'b', bought: true } }, NOW), false)
  assert.equal(isUnlinked({ ...missed, profile: { isPro: true, proUntil: '2027-01-20T00:00:00Z' } }, NOW), false)
  // Run out a moment ago, before the screen has caught up.
  assert.equal(isUnlinked({ ...missed, profile: { isPro: false, proUntil: '2026-12-26T00:00:00Z' } }, NOW), false)
})

test('someone with Pro from invites is, once the store has a purchase of theirs', () => {
  const invited = { ...missed, profile: { isPro: true, proUntil: '2027-01-20T00:00:00Z' } }
  assert.equal(isUnlinked({ ...invited, refused: { userId: 'a', bought: true } }, NOW), true)
  assert.equal(isUnlinked({ ...invited, refused: { userId: 'b', bought: true } }, NOW), false)
})

test('without a tap it asks at most once a minute, and a clock set back does not stop it', () => {
  assert.equal(mayCheckLink(null, NOW), true)
  assert.equal(mayCheckLink(NOW, NOW + LINK_CHECK_EVERY_MS - 1), false)
  assert.equal(mayCheckLink(NOW, NOW + LINK_CHECK_EVERY_MS), true)
  assert.equal(mayCheckLink(NOW, NOW - 5000), true)
})
