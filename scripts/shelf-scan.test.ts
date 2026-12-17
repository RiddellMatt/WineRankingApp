import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const menu = await server.ssrLoadModule('/src/menuMatch.ts')
const free = await server.ssrLoadModule('/src/lib/freeScans.ts')
const copy = await server.ssrLoadModule('/src/lib/paywallCopy.ts')

test.after(async () => {
  await server.close()
})

const match = (line: string, score: number) => ({ line, score, reasons: [] })

test('a second shelf photo adds new bottles once, best first', () => {
  const first = [match('Catena Malbec 2021', 80), match('Cloudy Bay Sauvignon Blanc', 60)]
  const second = [match('catena malbec, 2021', 80), match('Ridge Geyserville', 90), match('Ridge  Geyserville', 90)]
  const merged = menu.mergeMenuMatches(first, second)
  assert.deepEqual(
    merged.map((m: { line: string }) => m.line),
    ['Ridge Geyserville', 'Catena Malbec 2021', 'Cloudy Bay Sauvignon Blanc'],
  )
  assert.equal(menu.mergeMenuMatches([], second), second)
})

test('shelf results match on the grape and region the label shows', () => {
  const cellar = [
    { id: '1', name: 'Malbec', winery: 'Catena', vintage: 2019, type: 'Red', varietal: 'Malbec', region: 'Mendoza',
      ratingEnjoyment: 9, rating: 9, status: 'tried', notes: '', purchasedAt: '', price: null, taste: {}, addedAt: 1 },
    { id: '2', name: 'Sauvignon Blanc', winery: 'Kim Crawford', vintage: 2022, type: 'White', varietal: 'Sauvignon Blanc',
      region: 'Marlborough', ratingEnjoyment: 4, rating: 4, status: 'tried', notes: '', purchasedAt: '', price: null, taste: {}, addedAt: 2 },
  ]
  const shelf = [
    { vintage: '2021', winery: 'Zuccardi', name: 'Serie A', price: '$19.99', description: 'Malbec · Mendoza · Red' },
    { vintage: '2023', winery: 'Oyster Bay', name: 'Estate', price: '$16.99', description: 'Sauvignon Blanc · Marlborough · White' },
  ]
  const ranked = menu.matchParsedMenuWines(shelf, cellar, 'taste_first')
  assert.match(ranked[0].line, /Zuccardi/)
})

test('free scans are a lifetime allowance per kind, and invite bonuses add to wine lists', () => {
  assert.equal(free.remainingFreeScans('menu', 0, 0, false), 3)
  assert.equal(free.remainingFreeScans('menu', 2, 0, false), 1)
  assert.equal(free.remainingFreeScans('menu', 9, 0, false), 0)
  assert.equal(free.remainingFreeScans('menu', 3, 3, false), 3)
  assert.equal(free.remainingFreeScans('menu', 0, 0, true), 2)
  assert.equal(free.remainingFreeScans('label', 0, 5, false), 2)
  assert.equal(free.remainingFreeScans('label', 0, 0, true), 0)
  free.setFreeScansLeft('menu', 2)
  free.setFreeScansLeft('label', 1)
  assert.equal(free.freeScansLeft('menu'), 2)
  assert.equal(free.freeScansLeft('label'), 1)
  free.setFreeScansLeft('menu', -1)
  assert.equal(free.freeScansLeft('menu'), 0)
})

test('the free scan line names the kind and what saving the account adds', () => {
  assert.equal(free.freeScanLine('menu', 1, false), '1 free wine-list scan left.')
  assert.match(free.freeScanLine('menu', 0, true), /No free wine-list scans left\. Save your account for 1 more\./)
  assert.match(free.freeScanLine('label', 0, true), /read on this phone/)
})

test('the shelf paywall talks about shops', () => {
  const shelf = copy.paywallCopy('shelf_scan')
  assert.match(shelf.title, /shop/)
  assert.match(shelf.benefits[0], /shelf scans/)
})

test('a word shared by name and winery does not count twice toward "In your cellar"', () => {
  const cellar = [
    { id: '1', name: 'Barolo Cannubi', winery: 'Marchesi di Barolo', vintage: 2018, type: 'Red', varietal: 'Nebbiolo',
      region: 'Piedmont', ratingEnjoyment: 9.5, rating: 9.5, status: 'tried', notes: '', purchasedAt: '', price: null, taste: {}, addedAt: 1 },
  ]
  const list = [
    { vintage: '2019', winery: 'Pio Cesare', name: 'Barolo', price: '$118', description: 'Nebbiolo, Piedmont' },
    { vintage: '2018', winery: 'Marchesi di Barolo', name: 'Barolo Cannubi', price: '$140' },
  ]
  const ranked = menu.matchParsedMenuWines(list, cellar, 'taste_first')
  const other = ranked.find((m: { line: string }) => /Pio Cesare/.test(m.line))
  const same = ranked.find((m: { line: string }) => /Cannubi/.test(m.line))
  assert.ok(!other.reasons.some((r: string) => r.startsWith('In your cellar')))
  assert.ok(same.reasons.some((r: string) => r.startsWith('In your cellar')))
})
