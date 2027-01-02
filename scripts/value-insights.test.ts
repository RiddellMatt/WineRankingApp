import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceVerdict } from '../src/lib/valueInsights.ts'

const LABELS = ['Under $15', '$15–25', '$25–40', '$40–75', '$75+']

/** One pair per price range, cheapest first: how many scored wines, and their average as shown. */
const verdict = (...rows: [number, number][]) =>
  priceVerdict(LABELS.map((label, i) => ({ label, count: rows[i]?.[0] ?? 0, avg: rows[i]?.[0] ? rows[i]![1] : null, wines: [] })))

const NONE: [number, number] = [0, 0]

test('no verdict without two ranges of three scored wines', () => {
  assert.equal(verdict(), null)
  assert.equal(verdict([6, 8]), null)
  assert.equal(verdict([2, 7], [2, 8], [2, 9]), null)
  assert.equal(verdict([5, 7], [2, 9]), null)
})

test('the headline agrees with the figures: the best range is in the middle (#1116)', () => {
  // Three wines each at $20, $30 and $80. It used to say "under $30 as much as pricier ones".
  assert.equal(verdict(NONE, [3, 8], [3, 9], NONE, [3, 7.5]), 'You score $25–40 bottles best')
})

test('rising and falling averages', () => {
  assert.equal(verdict([3, 8], [3, 8.2], [3, 8.5]), 'Pricier bottles score a little higher for you')
  assert.equal(verdict([3, 5.3], NONE, NONE, [3, 8.7]), 'Spending more pays off for you')
  assert.equal(verdict([3, 8.5], [3, 8]), 'You enjoy cheaper bottles more')
})

test('under 0.3 apart is about the same, either way round', () => {
  assert.match(verdict([3, 8.25], [3, 8.5]) ?? '', /about the same/)
  assert.match(verdict([3, 8.5], [3, 8.25]) ?? '', /about the same/)
  assert.doesNotMatch(verdict([3, 8], [3, 8.3]) ?? '', /about the same/)
})

test('a range of two wines on the chart can undo a headline', () => {
  assert.equal(verdict([3, 8], [2, 9.5], [3, 8.5]), null, 'it averages higher than the best')
  assert.equal(verdict([3, 8], [2, 6], [3, 8.1]), null, 'not about the same with a 6 between them')
  assert.equal(verdict([3, 8], [2, 7], [3, 9]), 'You score $25–40 bottles best', 'not a steady rise')
})

test('two ranges that are level are not ranked', () => {
  assert.equal(verdict([3, 9], [3, 7], [3, 9]), null)
})

test('the cheapest range reads as words', () => {
  assert.equal(verdict([3, 9], [3, 7], [3, 8]), 'You score bottles under $15 best')
})

test('a smaller range level with the best, or nearly, blocks it', () => {
  assert.equal(verdict([2, 9], [3, 7], [3, 9]), null)
  assert.equal(verdict(NONE, [2, 8.75], [3, 7], [3, 9]), null, 'within 0.3 below')
  assert.equal(verdict([3, 7], [3, 9], [1, 8.75], [3, 7]), null, 'one bottle counts too')
  // It blocks a "best", not a direction: the ranges that are compared still rise.
  assert.equal(verdict(NONE, [1, 8.75], [3, 7], [3, 9]), 'Spending more pays off for you')
  assert.equal(verdict([2, 8.5], [3, 7], [3, 9]), 'You score $25–40 bottles best', '0.5 below')
})

test('no "spending more" while a dearer bottle than any compared scores lower', () => {
  assert.equal(verdict([3, 7], [3, 8.5], NONE, NONE, [1, 3]), null)
  assert.equal(verdict([3, 8], [3, 8.5], NONE, NONE, [1, 8.25]), null, 'a little higher, too')
  assert.equal(verdict([3, 7], [3, 8.5], NONE, NONE, [1, 8.5]), 'Spending more pays off for you')
})
