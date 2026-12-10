import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const errors = await server.ssrLoadModule('/src/lib/functionError.ts')

test.after(async () => {
  await server.close()
})

const quiet = console.warn
test.beforeEach(() => {
  console.warn = () => {}
})
test.afterEach(() => {
  console.warn = quiet
})

test('scan messages written for people are shown as they are', () => {
  const limit = "You've used all 30 AI menu and shelf scans this month."
  assert.equal(errors.scanErrorMessage(limit, 'quota_exceeded'), limit)
  assert.equal(errors.isRetryableScanError('quota_exceeded'), false)
})

test('raw and upstream scan errors become one plain sentence', () => {
  for (const [message, code] of [
    ['Gemini 503 upstream', undefined],
    ['TypeError: cannot read properties of undefined', 'server_error'],
    ['Scan service is not deployed. Run the ai-scan-uploads migration.', 'not_configured'],
  ]) {
    const shown = errors.scanErrorMessage(message, code)
    assert.doesNotMatch(shown, /Gemini|TypeError|deploy|migration|Supabase/i)
    assert.equal(errors.isRetryableScanError(code), true)
  }
})

test('a dropped connection says so, without developer words', () => {
  const shown = errors.scanErrorMessage('Failed to fetch', 'network_error')
  assert.equal(shown, errors.CONNECTION_ERROR_MESSAGE)
  assert.doesNotMatch(shown, /scan-label|migration|deploy/i)
})
