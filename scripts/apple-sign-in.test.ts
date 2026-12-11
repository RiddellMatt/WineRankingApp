import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const apple = await server.ssrLoadModule('/src/lib/appleSignIn.ts')

test.after(async () => {
  await server.close()
})

test('the raw nonce is random hex and Apple gets its SHA-256', async () => {
  const a = apple.createRawNonce()
  const b = apple.createRawNonce()
  assert.match(a, /^[0-9a-f]{64}$/)
  assert.notEqual(a, b)
  assert.equal(
    await apple.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
})

test('the name from Apple joins the parts that are there', () => {
  assert.equal(apple.appleFullName('Ada', 'Lovelace'), 'Ada Lovelace')
  assert.equal(apple.appleFullName(' Ada ', ''), 'Ada')
  assert.equal(apple.appleFullName('', ''), '')
  assert.equal(apple.appleFullName(undefined, undefined), '')
})

test('only placeholder profile names are replaced by the Apple name', () => {
  assert.equal(apple.isPlaceholderDisplayName('Wine lover', 'x@y.com'), true)
  assert.equal(apple.isPlaceholderDisplayName('', 'x@y.com'), true)
  assert.equal(apple.isPlaceholderDisplayName('q7f2k9z4mb', 'q7f2k9z4mb@privaterelay.appleid.com'), true)
  assert.equal(apple.isPlaceholderDisplayName('Ada', 'ada@example.com'), true)
  assert.equal(apple.isPlaceholderDisplayName('Ada Lovelace', 'ada@example.com'), false)
  assert.equal(apple.isPlaceholderDisplayName('Sommelier Sam', ''), false)
})

test('a token for an unlisted client ID is recognised, so the browser flow takes over', () => {
  assert.equal(apple.isAudienceRejection('Unacceptable audience in id_token: [com.northline.decanti]'), true)
  assert.equal(apple.isAudienceRejection('Invalid aud claim'), true)
  assert.equal(apple.isAudienceRejection('Nonces mismatch'), false)
  assert.equal(apple.isAudienceRejection('Identity is already linked to another user'), false)
})
