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

test('an empty sign-in names both missing fields in plain words', () => {
  assert.deepEqual(authEntry.authFieldErrors({ mode: 'signin', displayName: '', email: '', password: '' }), {
    email: 'Enter your email address.',
    password: 'Enter your password.',
  })
})

test('a mistyped email and a short new password are caught before sending', () => {
  assert.deepEqual(
    authEntry.authFieldErrors({ mode: 'signup', displayName: 'Sam', email: 'sam@example', password: 'abc' }),
    { email: 'Check the email address.', password: 'Use at least 6 characters.' },
  )
})

test('a password reset only needs the email', () => {
  assert.deepEqual(authEntry.authFieldErrors({ mode: 'forgot', displayName: '', email: ' sam@example.com ', password: '' }), {})
})
