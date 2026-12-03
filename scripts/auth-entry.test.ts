import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const authEntry = await server.ssrLoadModule('/src/lib/authEntry.ts')

test.after(async () => {
  await server.close()
})

test('a wide window keeps the email form open', () => {
  assert.equal(
    authEntry.emailFormVisible({ phone: false, emailOpened: false, hasReferral: false }),
    true,
  )
})

test('a phone hides email until someone opens it', () => {
  assert.equal(
    authEntry.emailFormVisible({ phone: true, emailOpened: false, hasReferral: false }),
    false,
  )
  assert.equal(
    authEntry.emailFormVisible({ phone: true, emailOpened: true, hasReferral: false }),
    true,
  )
})

test('an invite on a phone opens the email fields it needs', () => {
  assert.equal(
    authEntry.emailFormVisible({ phone: true, emailOpened: false, hasReferral: true }),
    true,
  )
})
