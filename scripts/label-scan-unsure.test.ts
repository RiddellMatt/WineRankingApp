import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const api = await server.ssrLoadModule('/src/lib/labelScanApi.ts')

test.after(async () => {
  await server.close()
})

test('uncertain fields keep only known names, once each', () => {
  assert.deepEqual(api.normalizeUncertainFields(['Vintage', 'region', 'vintage', 'price', 3]), [
    'vintage',
    'region',
  ])
  assert.deepEqual(api.normalizeUncertainFields(null), [])
  assert.deepEqual(api.normalizeUncertainFields('vintage'), [])
})

test('the summary asks to check unsure fields, or lists what was filled', () => {
  assert.equal(
    api.labelScanSummary(['name', 'vintage'], ['vintage']),
    "We think this is right, but the label wasn't clear. Check the vintage.",
  )
  assert.equal(
    api.labelScanSummary(['name', 'vintage', 'region', 'varietal'], ['vintage', 'region', 'varietal']),
    "We think this is right, but the label wasn't clear. Check the vintage, region and grape.",
  )
  assert.equal(
    api.labelScanSummary(['name', 'winery'], []),
    'Updated name, winery from AI label scan.',
  )
})

test('the label prompt asks for uncertain fields and the server filters them', () => {
  const source = readFileSync('supabase/functions/scan-label/index.ts', 'utf8')
  assert.match(source, /"uncertain":\["vintage"\]/)
  assert.match(source, /uncertain: normalizeUncertain\(raw\.uncertain, fields\)/)
})

test('a menu or shelf photo with no wines does not use up a scan', () => {
  const source = readFileSync('supabase/functions/scan-menu/index.ts', 'utf8')
  // The scan is reserved before Gemini runs and released when nothing is found.
  assert.match(source, /if \(wines\.length === 0\) \{\s*await reservation\?\.release\(\)/)
  assert.doesNotMatch(source, /from\('menu_scan_usage'\)\.insert/)
})
