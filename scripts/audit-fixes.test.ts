import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const csv = await server.ssrLoadModule('/src/lib/cellarCsv.ts')
const ready = await server.ssrLoadModule('/src/lib/statsReadyPrompt.ts')

test.after(async () => {
  await server.close()
})
beforeEach(() => store.clear())

test('a CSV cell is quoted only when it needs to be', () => {
  assert.equal(csv.csvCell('Malbec'), 'Malbec')
  assert.equal(csv.csvCell('Red, dry'), '"Red, dry"')
  assert.equal(csv.csvCell('He said "wow"'), '"He said ""wow"""')
  assert.equal(csv.csvCell('two\nlines'), '"two\nlines"')
  assert.equal(csv.csvCell(null), '')
  assert.equal(csv.csvCell(2019), '2019')
})

test('a cell that looks like a formula opens as text in a spreadsheet', () => {
  assert.equal(csv.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"')
  assert.equal(csv.csvCell('+1'), "'+1")
  assert.equal(csv.csvCell('@sum'), "'@sum")
})

test('the cellar CSV has a header, one row per wine and accents Excel can read', () => {
  const wines = [
    { id: '1', name: 'Rosé', winery: 'Château A', vintage: 2022, type: 'Rosé', varietal: 'Grenache', region: 'Provence',
      ratingEnjoyment: 8, rating: 8, status: 'tried', notes: 'Crisp, light', purchasedAt: '', price: 20, taste: {}, addedAt: 1 },
    { id: '2', name: 'Barolo', winery: 'B', vintage: 2018, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont',
      ratingEnjoyment: null, rating: null, status: 'wishlist', notes: '', purchasedAt: '', price: null, taste: {}, addedAt: 2 },
  ]
  const text: string = csv.cellarToCsv(wines, 'taste_first')
  assert.ok(text.startsWith('\uFEFFStatus,Name,Winery'))
  const lines = text.trimEnd().split('\r\n')
  assert.equal(lines.length, 3)
  assert.match(lines[1], /^Tried,Rosé,Château A,2022,/)
  assert.match(lines[1], /"Crisp, light"$/)
  assert.match(lines[2], /^Want to try,Barolo,/)
})

test('the stats-ready card waits for three ratings, skips Pro and shows once per account', () => {
  assert.equal(ready.statsReadyPromptDue({ pro: false, ratedCount: 2, userId: 'u' }), false)
  assert.equal(ready.statsReadyPromptDue({ pro: true, ratedCount: 5, userId: 'u' }), false)
  assert.equal(ready.statsReadyPromptDue({ pro: false, ratedCount: 3, userId: 'u' }), true)
  ready.dismissStatsReadyPrompt('u')
  assert.equal(ready.statsReadyPromptDue({ pro: false, ratedCount: 3, userId: 'u' }), false)
  assert.equal(ready.statsReadyPromptDue({ pro: false, ratedCount: 3, userId: 'other' }), true)
})
