import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const f = await server.ssrLoadModule('/src/lib/scanFailure.ts')

test.after(async () => {
  await server.close()
})

const DEV_WORDS = /supabase|edge function|gemini|invalid session|stack|undefined|null/i

test('a photo with no wines says so and offers another photo', () => {
  const menu = f.noWinesFailure('menu', true)
  assert.match(menu.title, /Couldn't spot any wines/)
  assert.match(menu.detail, /closer/)
  assert.equal(menu.anotherPhoto, true)
  assert.equal(menu.retrySame, false)
  assert.equal(menu.scanKept, true)
  assert.match(f.noWinesFailure('shelf', true).title, /labels/)
  // The on-device reader never touches the free allowance, so there's nothing to say.
  assert.equal(f.noWinesFailure('menu', false).scanKept, false)
})

test('offline failures say so and suggest trying again when connected', () => {
  for (const mode of ['menu', 'shelf']) {
    const failure = f.scanRequestFailure(mode, { message: 'boom', code: 'upstream_error' }, false)
    assert.equal(failure.title, "You're offline")
    assert.match(failure.detail, /once you're connected/)
    assert.equal(failure.anotherPhoto, true)
    assert.equal(failure.retrySame, true)
    assert.equal(failure.scanKept, true)
    assert.equal(failure.reason, 'offline')
  }
  // Offline wins even when the error is a plain network error or unknown.
  assert.equal(f.scanRequestFailure('menu', null, false).title, "You're offline")
})

test('a dropped connection while online offers the same photo again', () => {
  const failure = f.scanRequestFailure('menu', { message: 'x', code: 'network_error' }, true)
  assert.equal(failure.title, "Couldn't connect")
  assert.equal(failure.retrySame, true)
  assert.equal(failure.anotherPhoto, true)
  // The request may have reached the server, so don't promise the scan was kept.
  assert.equal(failure.scanKept, false)
})

test('server failures say what went wrong in plain words, with a next step', () => {
  const upstream = f.scanRequestFailure('menu', { message: 'Gemini 503 upstream', code: 'upstream_error' }, true)
  assert.equal(upstream.title, "The scan didn't go through")
  assert.doesNotMatch(upstream.detail, DEV_WORDS)
  assert.equal(upstream.anotherPhoto, true)
  assert.equal(upstream.retrySame, true)
  assert.equal(upstream.scanKept, true)

  const bad = f.scanRequestFailure('menu', { message: 'That photo is too large. Try a smaller one.', code: 'bad_image' }, true)
  assert.equal(bad.detail, 'That photo is too large. Try a smaller one.')
  assert.equal(bad.anotherPhoto, true)
  assert.equal(bad.retrySame, false)

  const unknown = f.scanRequestFailure('menu', null, true)
  assert.equal(unknown.anotherPhoto, true)
  assert.equal(unknown.retrySame, true)
  assert.equal(unknown.scanKept, false)
})

test('limits are explained without photo buttons that cannot help', () => {
  for (const code of ['pro_required', 'quota_exceeded', 'auth_required', 'rate_limited']) {
    const failure = f.scanRequestFailure('menu', { message: 'Invalid session.', code }, true)
    assert.equal(failure.anotherPhoto, false, code)
    assert.equal(failure.retrySame, false, code)
    assert.equal(failure.scanKept, false, code)
    assert.ok(failure.title.length > 0)
  }
  const auth = f.scanRequestFailure('shelf', { message: 'Invalid session.', code: 'auth_required' }, true)
  assert.equal(auth.detail, 'Sign in to scan a shelf.')
  const pro = f.scanRequestFailure('menu', { message: '', code: 'pro_required' }, true)
  assert.ok(pro.detail.length > 0)
})

// Acceptance criterion 3: a failed scan doesn't use up a free scan. The server
// holds a scan before the AI call and releases it on every failure and on an
// empty result; the client only changes its count from a successful response.
test('a failed or empty scan gives its held scan back on the server', () => {
  const src = readFileSync('supabase/functions/scan-menu/index.ts', 'utf8')
  const releases = src.match(/reservation\?\.release\(\)/g) ?? []
  // Too large, not a photo, AI failed, unreadable reply, cancelled, no wines.
  assert.ok(releases.length >= 6, `expected 6 releases, found ${releases.length}`)
  assert.match(src, /if \(wines\.length === 0\) \{\s*await reservation\?\.release\(\)/)
  assert.match(src, /quotaLimit - quotaCount - \(wines\.length > 0 \? 1 : 0\)/)
})

test('the menu scan screen only lowers the free count on a real result or pro_required', () => {
  const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
  const calls = src.match(/setFreeScansLeft\([^)]*\)/g) ?? []
  assert.deepEqual(calls, ['setFreeScansLeft(remaining)', 'setFreeScansLeft(0)'])
  assert.match(src, /scanError\?\.code === 'pro_required' && online\) \{\s*setFreeScansLeft\(0\)/)
})
