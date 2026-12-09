import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const config = await server.ssrLoadModule('/src/lib/supabaseConfig.ts')

test.after(async () => {
  await server.close()
})

test('Supabase email errors read as plain sentences', () => {
  const cases: [string, RegExp][] = [
    ['Invalid login credentials', /email and password don't match/],
    ['Email not confirmed', /Confirm your email first/],
    ['User already registered', /already an account/],
    ['Password should be at least 6 characters.', /at least 6 characters/],
    ['email rate limit exceeded', /Too many tries/],
    ['For security purposes, you can only request this after 42 seconds.', /Too many tries/],
    ['TypeError: Failed to fetch', /Check your connection/],
    ['Unable to validate email address: invalid format', /doesn't look right/],
  ]
  for (const [raw, expected] of cases) {
    assert.match(config.friendlyEmailAuthError(raw), expected, raw)
  }
})

test('unknown errors pass through unchanged', () => {
  assert.equal(config.friendlyEmailAuthError('Something new'), 'Something new')
})
