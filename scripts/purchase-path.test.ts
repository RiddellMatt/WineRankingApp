import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const { purchasePath } = await server.ssrLoadModule('/src/lib/purchasePath.ts')

test.after(async () => {
  await server.close()
})

test('iOS and Android buy through their store when RevenueCat is configured', () => {
  assert.equal(purchasePath('ios', true), 'store')
  assert.equal(purchasePath('android', true), 'store')
})

test('a native build without RevenueCat never falls back to Stripe', () => {
  assert.equal(purchasePath('ios', false), 'unavailable')
  assert.equal(purchasePath('android', false), 'unavailable')
})

test('the website uses Stripe checkout', () => {
  assert.equal(purchasePath('web', false), 'external')
  assert.equal(purchasePath('web', true), 'external')
})
