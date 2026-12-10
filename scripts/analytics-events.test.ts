import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const push = await server.ssrLoadModule('/src/lib/pushNotifications.ts')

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
