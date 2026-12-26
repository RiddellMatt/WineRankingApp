import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const lib = await server.ssrLoadModule('/src/lib/friendRatings.ts')
const pours = await server.ssrLoadModule('/src/lib/winePours.ts')

test.after(async () => {
  await server.close()
})

let id = 0
const wine = (name: string, score: number, extra: Record<string, unknown> = {}) => ({
  id: String(++id), name, winery: '', vintage: null, varietal: '', region: '', type: 'Red', status: 'tried',
  ratingEnjoyment: score, rating: score, notes: '', purchasedAt: '', price: null, taste: {}, addedAt: id,
  ...extra,
})
const sam = (w: object) => ({ friendId: 'sam', friendName: 'Sam', wine: w })
const alex = (w: object) => ({ friendId: 'alex', friendName: 'Alex', wine: w })

const friends = [
  sam(wine('Malbec', 9, { winery: 'Catena Zapata', vintage: 2019, varietal: 'Malbec', region: 'Mendoza, Argentina' })),
  alex(wine('Malbec Argentino', 8, { winery: 'Catena', vintage: 2021, varietal: 'Malbec', region: 'Mendoza' })),
  alex(wine('Alamos Malbec', 7, { winery: 'Alamos', varietal: 'Malbec', region: 'Mendoza, Argentina' })),
  sam(wine('Chardonnay', 8.5, { winery: 'Catena Zapata', type: 'White', varietal: 'Chardonnay', region: 'Mendoza' })),
  sam(wine('Russian River Pinot Noir', 6, { winery: 'Sea Smoke', varietal: 'Pinot Noir', region: 'Sonoma' })),
  alex(wine('Unrated thing', 0, { winery: 'Nobody' })),
  alex(wine('Wishlist Barolo', 9, { winery: 'Vietti', varietal: 'Nebbiolo', status: 'wishlist' })),
]

test('layer 1: the same wine, any vintage', () => {
  const r = lib.findFriendRatings({ name: 'Catena Zapata Malbec', winery: 'Catena Zapata' }, friends)
  assert.equal(r.level, 'wine')
  assert.equal(r.entries.length, 1)
  assert.equal(lib.friendRatingsLine(r), 'Sam rated this 9/10 (the 2019)')
})

test('layer 1 from a menu line with no winery field', () => {
  const r = lib.findFriendRatings({ name: 'Alamos Malbec 2022', extraText: '2022 Alamos Malbec Mendoza' }, friends)
  assert.equal(r.level, 'wine')
  assert.equal(r.entries[0].friendName, 'Alex')
})

test('wineries that disagree are not the same wine', () => {
  assert.equal(
    lib.isSameWine({ name: 'Malbec', winery: 'Alamos' }, friends[0].wine),
    false,
  )
})

test('a bare grape name is never "the same wine"', () => {
  assert.equal(lib.isSameWine({ name: 'Malbec' }, wine('Malbec', 8)), false)
})

test('layer 2: other wines from the same producer', () => {
  const r = lib.findFriendRatings({ name: 'Catena Cabernet Sauvignon', winery: 'Catena' }, friends)
  assert.equal(r.level, 'winery')
  // Sam's Catena Zapata Malbec and Chardonnay, and Alex's Catena Malbec Argentino.
  assert.equal(r.entries.length, 3)
  assert.equal(r.friendCount, 2)
  assert.match(lib.friendRatingsLine(r), /^Sam and Alex have rated Catena Zapata wines, average 8\.5\/10$/)
})

test('layer 3: same grape and region', () => {
  const r = lib.findFriendRatings({ name: 'Zuccardi Malbec', winery: 'Zuccardi', region: 'Mendoza' }, friends)
  assert.equal(r.level, 'style')
  assert.equal(r.label, 'Mendoza Malbec')
  assert.equal(r.entries.length, 3)
  assert.equal(lib.friendRatingsLine(r), '2 friends have rated Mendoza Malbec, average 8.0/10')
})

test('layer 3 with a region that friends have not had finds nothing', () => {
  const r = lib.findFriendRatings({ name: 'Cahors Malbec', winery: 'Lagrezette', region: 'Cahors' }, friends)
  assert.equal(r, null)
})

test('layer 3 falls back to the grape when the wine names no region', () => {
  const r = lib.findFriendRatings({ name: 'Some Pinot Noir' }, friends)
  assert.equal(r.level, 'style')
  assert.equal(r.label, 'Pinot Noir')
  assert.equal(lib.friendRatingsLine(r), 'Sam rated a Pinot Noir 6/10')
})

test('unrated and wishlist bottles are left out', () => {
  assert.equal(lib.findFriendRatings({ name: 'Vietti Barolo', winery: 'Vietti' }, friends), null)
  assert.equal(lib.findFriendRatings({ name: 'Nobody special', winery: 'Nobody' }, friends), null)
})

test('nothing from friends means nothing shown', () => {
  assert.equal(lib.findFriendRatings({ name: 'Catena Malbec' }, []), null)
})

test('several friends on the same wine are named with their scores', () => {
  const both = [
    sam(wine('Malbec', 9, { winery: 'Catena' })),
    alex(wine('Catena Malbec', 7.5, { winery: '' })),
  ]
  const r = lib.findFriendRatings({ name: 'Catena Malbec', winery: 'Catena' }, both)
  assert.equal(r.level, 'wine')
  assert.equal(lib.friendRatingsLine(r), 'Sam 9/10, Alex 7.5/10')
})

test('an unknown region still matches friends who wrote the same region', () => {
  const list = [sam(wine('Black Malbec', 8, { winery: 'Clos Triguedina', varietal: 'Malbec', region: 'Cahors, France' }))]
  const r = lib.findFriendRatings({ name: 'Lagrezette Malbec', winery: 'Lagrezette', region: 'Cahors' }, list)
  assert.equal(r.level, 'style')
  assert.equal(r.label, 'Cahors Malbec')
})

/** Scanned winery and name, the friend's winery and name, and whether they are one wine (#423). */
const SAME_WINE: [string, string, string, string, boolean][] = [
  ['Penfolds', 'Bin 28', 'Penfolds', 'Bin 389', false],
  ['Jordan', 'Cabernet Sauvignon', '', 'Cabernet Sauvignon', false],
  ['', 'Cabernet Sauvignon', 'Jordan', 'Cabernet Sauvignon', false],
  ['', 'Cabernet Sauvignon', '', 'Cabernet Sauvignon', false],
  ['Meiomi', 'Pinot Noir', '', 'Pinot Noir', false],
  ['Duckhorn', 'Napa Valley Merlot', '', 'Napa Valley Merlot', false],
  ['Ruffino', 'Chianti Classico', '', 'Chianti Classico', false],
  ['Château Margaux', 'Margaux', '', 'Margaux', false],
  ['Château Margaux', 'Margaux', 'Château Palmer', 'Margaux', false],
  ['Caymus', 'Cabernet Sauvignon', 'Caymus', 'Special Selection Cabernet Sauvignon', false],
  ['Caymus', 'Special Selection Cabernet Sauvignon', 'Caymus', 'Cabernet Sauvignon', false],
  ['Catena', 'Malbec', 'Catena', 'Malbec Reserva', false],
  ['Catena Zapata', 'Malbec', 'Catena', 'Malbec Argentino', false],
  ['La Crema', 'Pinot Noir', 'La Crema', 'Chardonnay', false],
  ['Ruffino', 'Prosecco', 'Ruffino', 'Pinot Grigio', false],
  ['', 'Silver Oak Cabernet Sauvignon', 'Caymus', 'Cabernet Sauvignon', false],
  ['Penfolds', 'Bin 389', 'Penfolds', 'Bin 389', true],
  ['', 'Penfolds Bin 389', 'Penfolds', 'Bin 389', true],
  ['Catena', 'Malbec Reserve', 'Catena', 'Malbec Reserva', true],
  ['Catena', 'Malbec Argentino', 'Catena', 'Malbec Argentino', true],
  ['Catena Zapata', 'Malbec', 'Catena', 'Malbec', true],
  ['', 'Caymus Cabernet Sauvignon', 'Caymus', 'Cabernet Sauvignon', true],
  ['Caymus', 'Cab Sauv', 'Caymus', 'Cabernet Sauvignon', true],
  ['Kendall Jackson', 'Chardonnay', 'Kendall-Jackson', 'Chardonnay', true],
  ['Louis Jadot', 'Pouilly Fuisse', 'Louis Jadot', 'Pouilly-Fuisse', true],
  ['', 'Cloudy Bay Sauvignon Blanc', 'Cloudy Bay', 'Sauvignon Blanc (White)', true],
  ['Ridge', 'Geyserville', 'Ridge', 'Geyserville Zinfandel', true],
  ['', 'Opus One', 'Opus One', 'Opus One', true],
  ['', 'Tignanello', 'Antinori', 'Tignanello', true],
  ['Antinori', 'Tignanello', '', 'Tignanello', true],
  // Not in the issue's table: "Malbec Argentino" alone names no maker.
  ['', 'Malbec Argentino', 'Catena', 'Malbec Argentino', false],
]

for (const [winery, name, friendWinery, friendName, same] of SAME_WINE) {
  test(`${winery || '(no winery)'} | ${name} is ${same ? '' : 'not '}a friend's ${friendWinery || '(no winery)'} | ${friendName}`, () => {
    assert.equal(lib.isSameWine({ winery, name }, wine(friendName, 9, { winery: friendWinery })), same)
  })
}

test('a "Malbec Argentino" with no winery is not in the cellar because Catena\'s is', () => {
  const cellar = [wine('Malbec Argentino', 9, { winery: 'Catena' })]
  assert.equal(pours.isInCellar(cellar, { name: 'Malbec Argentino', winery: '', vintage: null }), false)
  assert.equal(pours.isInCellar(cellar, { name: 'Malbec Argentino', winery: 'Catena', vintage: null }), true)
})

test('the rest of the menu line does not make it the same wine', () => {
  const special = wine('Special Selection Cabernet Sauvignon', 9, { winery: 'Caymus' })
  const extraText = 'Caymus Cabernet Sauvignon. Ask about the Special Selection'
  assert.equal(lib.isSameWine({ winery: 'Caymus', name: 'Cabernet Sauvignon', extraText }, special), false)
})

test('another vintage of the same wine is still "rated this", with the year the friend had', () => {
  const list = [sam(wine('Cabernet Sauvignon', 9, { winery: 'Caymus', vintage: 2019 }))]
  const r = lib.findFriendRatings({ name: 'Cabernet Sauvignon 2021', winery: 'Caymus' }, list)
  assert.equal(r.level, 'wine')
  assert.equal(lib.friendRatingsLine(r), 'Sam rated this 9/10 (the 2019)')
})

test('a different bottle falls through to the winery, then the style, then nothing', () => {
  const line = (query: object, friendWine: object) => {
    const r = lib.findFriendRatings(query, [sam(friendWine)])
    return r && lib.friendRatingsLine(r)
  }
  assert.equal(
    line({ winery: 'Penfolds', name: 'Bin 28' }, wine('Bin 389', 9, { winery: 'Penfolds' })),
    'Sam rated a Penfolds wine 9/10',
  )
  assert.equal(
    line({ winery: 'Jordan', name: 'Cabernet Sauvignon' }, wine('Cabernet Sauvignon', 9)),
    'Sam rated a Cabernet Sauvignon 9/10',
  )
  assert.equal(line({ winery: 'Château Margaux', name: 'Margaux' }, wine('Margaux', 9)), null)
})

test('blank names, unrated and wishlist wines give no line', () => {
  const bin = { winery: 'Penfolds', name: 'Bin 389' }
  const saved = (score: number, extra = {}) => [sam(wine('Bin 389', score, { winery: 'Penfolds', ...extra }))]
  assert.equal(lib.findFriendRatings(bin, saved(9)).level, 'wine')
  assert.equal(lib.findFriendRatings(bin, []), null)
  assert.equal(lib.findFriendRatings(bin, saved(0)), null)
  assert.equal(lib.findFriendRatings(bin, saved(9, { status: 'wishlist' })), null)
  assert.equal(lib.findFriendRatings({ ...bin, name: '  ' }, saved(9)), null)
  assert.equal(lib.findFriendRatings(bin, [sam(wine('  ', 9))]), null)
})

test("each friend's wine is read once, not once per menu line", () => {
  let reads = 0
  const w = wine('Bin 389', 8, { winery: 'Penfolds' })
  // The saved region is looked at only when a wine is read, not when it is compared.
  Object.defineProperty(w, 'region', { get: () => (reads++, 'South Australia') })
  lib.isSameWine({ winery: 'Penfolds', name: 'Bin 28' }, w)
  const once = reads
  assert.ok(once > 0)
  for (let line = 0; line < 100; line++) lib.isSameWine({ winery: 'Penfolds', name: `Bin ${line}` }, w)
  assert.equal(reads, once)
  // The same for a whole list, matching lines and others. The style layer looks at the region
  // again, so every line here is the wine or its winery's.
  const list = [sam(w)]
  lib.findFriendRatings({ winery: 'Penfolds', name: 'Bin 389' }, list)
  const listed = reads
  for (let line = 0; line < 100; line++) lib.findFriendRatings({ winery: 'Penfolds', name: line % 2 ? 'Bin 389' : `Bin ${line}` }, list)
  assert.equal(reads, listed)
})

// Most lines matching, with long names, is the slow case: every match used to read its line
// again for each of the 500 wines (over 2 s on the build machine). Reading it once takes about 0.1 s,
// so the bound is the spec's one second: room for a loaded machine, under half what it did.
test('500 friend wines and 100 menu lines, 75 of them matching, take under a second', () => {
  const name = (n: number) => `Cuvee ${n} Malbec Reserve`
  const winery = (i: number) => `Maker${i} Family Cellars`
  const list = Array.from({ length: 500 }, (_, i) =>
    sam(wine(name(1000 + i), 8, { winery: winery(i), varietal: 'Malbec', region: 'Napa Valley' })))
  const start = performance.now()
  const levels = Array.from({ length: 100 }, (_, i) =>
    lib.findFriendRatings({ winery: winery(i), name: name(i < 75 ? 1000 + i : 5000 + i) }, list).level)
  const ms = performance.now() - start
  assert.equal(levels.filter((level) => level === 'wine').length, 75)
  assert.equal(levels.filter((level) => level === 'winery').length, 25)
  assert.ok(ms < 1000, `took ${Math.round(ms)} ms`)
})
