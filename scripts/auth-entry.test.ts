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
    { email: 'Check the email address.', password: 'Use at least 8 characters.' },
  )
})

test('a new password needs 8 characters: 7 is stopped, 8 goes through', () => {
  const signUp = (password: string) =>
    authEntry.authFieldErrors({ mode: 'signup', displayName: 'Sam', email: 'sam@example.com', password })
  assert.deepEqual(signUp('a'.repeat(7)), { password: 'Use at least 8 characters.' })
  assert.deepEqual(signUp('a'.repeat(8)), {})
})

test('signing in with an older, shorter password is not stopped', () => {
  for (const length of [6, 7]) {
    assert.deepEqual(
      authEntry.authFieldErrors({ mode: 'signin', displayName: '', email: 'sam@example.com', password: 'a'.repeat(length) }),
      {},
    )
  }
})

test('a password reset only needs the email', () => {
  assert.deepEqual(authEntry.authFieldErrors({ mode: 'forgot', displayName: '', email: ' sam@example.com ', password: '' }), {})
})
