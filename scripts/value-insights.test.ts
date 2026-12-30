import { test } from 'node:test'
import assert from 'node:assert/strict'
import { greatForLess, priceVerdict } from '../src/lib/valueInsights.ts'
import type { Wine } from '../src/types.ts'

let n = 0
const wine = (price: number | null, score: number, region = '', varietal = ''): Wine =>
  ({
    id: String((n += 1)),
    name: `Wine ${n}`,
    winery: '',
    vintage: null,
    type: 'Red',
    varietal,
    region,
    price,
    ratingEnjoyment: score,
    ratingScale: 10,
    rating: score,
    notes: '',
    purchasedAt: '',
    status: 'tried',
    addedAt: 0,
  }) as Wine

test('needs enough priced bottles', () => {
  assert.equal(priceVerdict([wine(10, 8), wine(50, 8), wine(null, 9)]), null)
})

test('cheaper bottles enjoyed as much', () => {
  const v = priceVerdict([wine(12, 8), wine(15, 8), wine(18, 8), wine(40, 8), wine(60, 8.2), wine(80, 8)])
  assert.ok(v)
  assert.equal(v.split, 40)
  assert.match(v.sentence, /as much as pricier ones/)
})

test('spending more pays off', () => {
  const v = priceVerdict([wine(10, 5), wine(12, 6), wine(14, 5), wine(50, 9), wine(60, 8), wine(70, 9)])
  assert.ok(v)
  assert.match(v.sentence, /Spending more pays off/)
  assert.deepEqual([v.cheaperAvg, v.cheaperCount, v.pricierAvg, v.pricierCount], [5.3, 3, 8.7, 3])
})

test('great for less lists above-average groups that cost less than average', () => {
  const wines = [
    wine(15, 9, 'Mendoza, Argentina'),
    wine(18, 8.5, 'Mendoza, Argentina'),
    wine(80, 9, 'Napa Valley, USA'),
    wine(90, 9.5, 'Napa Valley, USA'),
    wine(12, 4, 'Somewhere'),
    wine(14, 5, 'Somewhere'),
  ]
  assert.deepEqual(
    greatForLess(wines, 'region', 'balanced').map((g) => [g.label, g.avgPrice]),
    [['Mendoza, Argentina', 17]],
  )
})

test('no verdict from fewer than three wines on a side', () => {
  assert.equal(priceVerdict([wine(20, 7), wine(20, 7), wine(20, 7), wine(20, 7), wine(60, 9), wine(70, 9)]), null)
})

test('a repeated price still gets a verdict when another split leaves three a side', () => {
  const v = priceVerdict([20, 20, 20, 20].map((p) => wine(p, 7)).concat([60, 60, 60].map((p) => wine(p, 9))))
  assert.ok(v)
  assert.deepEqual([v.split, v.cheaperCount, v.cheaperAvg, v.pricierCount, v.pricierAvg], [60, 4, 7, 3, 9])
})

test('great for less uses the same average as the rest of Stats', () => {
  const region = 'Mendoza, Argentina'
  const wines = [wine(10, 7, region), wine(12, 7, region), ...[50, 60, 70, 80].map((p) => wine(p, 6)), ...Array.from({ length: 10 }, () => wine(null, 9.5))]
  assert.deepEqual(greatForLess(wines, 'region', 'balanced'), [], 'below the usual score, so not great')
})

test('averages are the ones the screen shows: a quarter step stays exact', () => {
  const v = priceVerdict([10, 10, 10].map((p) => wine(p, 8.25)).concat([50, 50, 50].map((p) => wine(p, 9.25))))
  assert.deepEqual([v?.cheaperAvg, v?.pricierAvg], [8.25, 9.25])
})

test('a quarter-point gap is no difference, either way round', () => {
  const at = (cheap: number, dear: number) =>
    priceVerdict([10, 10, 10].map((p) => wine(p, cheap)).concat([50, 50, 50].map((p) => wine(p, dear))))?.sentence ?? ''
  assert.match(at(8.25, 8.5), /as much as/)
  assert.match(at(8.5, 8.25), /as much as/)
  assert.match(at(8, 8.5), /a little higher/)
  assert.match(at(8.5, 8), /cheaper bottles more/)
  assert.match(at(5, 6), /pays off/)
})
