import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { SHARE_CARD_FORMATS } from '../src/lib/shareCardFormats'

/**
 * Issue #407: the public share-cards bucket takes only what the app uploads.
 * Largest card measured in Chromium: 0.45 MB with long real-world text, 0.78 MB
 * with the whole 1080x1920 story card covered in random text.
 */
const LARGEST_CARD_BYTES = 782_265
const DIR = 'supabase/migrations'

/** The last `update storage.buckets ... where id = 'share-cards'` in migration order. */
function liveLimits(): { size: number; types: string[] } | undefined {
  let live: { size: number; types: string[] } | undefined
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(`${DIR}/${file}`, 'utf8').replace(/--[^\n]*/g, '')
    for (const [, set] of sql.matchAll(/update storage\.buckets\s+set([^;]*?)where id = 'share-cards'\s*;/gi)) {
      live = {
        size: Number(/file_size_limit\s*=\s*(\d+)/.exec(set)?.[1]),
        types: [...(/allowed_mime_types\s*=\s*array\[([^\]]*)\]/.exec(set)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]),
      }
    }
  }
  return live
}

test('share-cards accepts only PNG, the one type the app uploads', () => {
  assert.deepEqual(liveLimits()?.types, ['image/png'])
  const upload = /from\('share-cards'\)\.upload\([\s\S]*?\}\)/.exec(readFileSync('src/lib/wineShare.ts', 'utf8'))
  assert.match(upload?.[0] ?? '', /contentType: 'image\/png'/)
})

test('the size cap leaves clear room over the largest card', () => {
  const size = liveLimits()?.size ?? 0
  assert.ok(size >= LARGEST_CARD_BYTES * 5, `cap ${size} is too close to the largest card`)
  assert.ok(size <= 10 * 1024 * 1024, `cap ${size} is too loose for a public bucket`)
})

test('no share format is larger than the ones the cap was measured with', () => {
  for (const f of SHARE_CARD_FORMATS) {
    assert.ok(f.width * f.height <= 1080 * 1920, `${f.id} is larger: measure it and check the cap`)
  }
})
