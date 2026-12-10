import assert from 'node:assert/strict'
import test from 'node:test'
import { placeMenuInSpace } from '../src/lib/menuPlacement.ts'

// A 667px-tall phone with a 70px tab bar: the visible area ends at 597.
const TOP = 20
const BOTTOM = 597

test('opens below when the menu fits under the button', () => {
  assert.deepEqual(placeMenuInSpace({ top: 100, bottom: 148 }, 240, TOP, BOTTOM), {
    above: false,
    maxHeight: null,
  })
})

test('opens above when the button sits near the tab bar', () => {
  assert.deepEqual(placeMenuInSpace({ top: 489, bottom: 537 }, 240, TOP, BOTTOM), {
    above: true,
    maxHeight: null,
  })
})

test('caps the height on the roomier side when neither side fits', () => {
  // 300px above (minus gaps: 286), 249px below (minus gaps: 235).
  const placement = placeMenuInSpace({ top: 320, bottom: 348 }, 400, TOP, BOTTOM)
  assert.equal(placement.above, true)
  assert.equal(placement.maxHeight, 286)
})

test('never returns a negative height', () => {
  const placement = placeMenuInSpace({ top: 0, bottom: 600 }, 400, TOP, BOTTOM)
  assert.equal(placement.maxHeight, 0)
})
