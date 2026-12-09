import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const lib = await server.ssrLoadModule('/src/lib/friendRatings.ts')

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
