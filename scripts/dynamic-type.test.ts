import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_ROOT_PX, MIN_ROOT_PX, rootFontSizeFor } from '../src/lib/dynamicType'

test('the default iOS text size keeps the 16px root', () => {
  assert.equal(rootFontSizeFor(17), 16)
})

test('larger text sizes scale the root', () => {
  assert.equal(rootFontSizeFor(19), 17.88)
  assert.equal(rootFontSizeFor(23), 21.65)
})

test('accessibility and tiny sizes are clamped', () => {
  assert.equal(rootFontSizeFor(53), MAX_ROOT_PX)
  assert.equal(rootFontSizeFor(12), MIN_ROOT_PX)
})

test('a bad reading falls back to 16px', () => {
  assert.equal(rootFontSizeFor(Number.NaN), 16)
  assert.equal(rootFontSizeFor(0), 16)
})
