import { test } from 'node:test'
import assert from 'node:assert/strict'
import { topListEntries, topListText, topListTitle } from '../src/lib/topList.ts'
import type { Wine } from '../src/types.ts'

let n = 0
const wine = (name: string, score: number, status: Wine['status'] = 'tried'): Wine =>
  ({
    id: String((n += 1)),
    name,
    winery: 'Winery',
    vintage: 2020,
    type: 'Red',
    varietal: '',
    region: '',
    price: null,
    ratingEnjoyment: score,
    ratingScale: 10,
    rating: score,
    notes: 'private note',
    purchasedAt: 'Home',
    status,
    addedAt: 0,
  }) as Wine

test('top list takes the ten best tried wines, without private fields', () => {
  const wines = [
    ...Array.from({ length: 12 }, (_, i) => wine(`W${i}`, 5 + i * 0.25)),
    wine('Wish', 10, 'wishlist'),
  ]
  const entries = topListEntries(wines, 'taste_first')
  assert.equal(entries.length, 10)
  assert.equal(entries[0]!.name, 'W11')
  assert.ok(!entries.some((e) => e.name === 'Wish'))
  assert.deepEqual(Object.keys(entries[0]!).sort(), ['name', 'score', 'type', 'vintage', 'winery'])
})

test('titles use the first name only', () => {
  assert.equal(topListTitle('Matt Smith', 10), 'Matt’s top 10 wines')
  assert.equal(topListTitle('', 4), 'My top 4 wines')
  assert.equal(topListTitle('Wine lover', 10), 'My top 10 wines', 'not “Wine’s” (#610)')
})

test('text fallback numbers the list', () => {
  const text = topListText('My top 3 wines', [
    { name: 'A', winery: 'X', vintage: '', type: 'Red', score: '9/10' },
  ])
  assert.match(text, /^My top 3 wines\n1\. A, X \(9\/10\)/)
})
