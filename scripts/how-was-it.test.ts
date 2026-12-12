import { test } from 'node:test'
import assert from 'node:assert/strict'
import { howWasItCopy, howWasItFireAt, reminderIdForWine } from '../src/lib/howWasIt.ts'

test('an evening save is asked about the next morning at 10', () => {
  const at = howWasItFireAt(new Date(2026, 11, 12, 20, 30))
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()], [2026, 11, 13, 10, 0])
})

test('a save after midnight is asked about the same morning', () => {
  const at = howWasItFireAt(new Date(2026, 11, 13, 1, 15))
  assert.deepEqual([at.getDate(), at.getHours()], [13, 10])
})

test('month ends roll over', () => {
  const at = howWasItFireAt(new Date(2026, 11, 31, 21, 0))
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate()], [2027, 0, 1])
})

test('reminder ids are stable positive ints', () => {
  const id = reminderIdForWine('3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b')
  assert.equal(id, reminderIdForWine('3f2b8c1e-4a5d-4e6f-9a0b-1c2d3e4f5a6b'))
  assert.ok(Number.isInteger(id) && id > 0 && id <= 2_000_000_000)
  assert.notEqual(id, reminderIdForWine('another-wine'))
})

test('copy names the wine, or falls back', () => {
  assert.equal(howWasItCopy('Barolo Riserva').body, 'Rate the Barolo Riserva while you remember it.')
  assert.equal(howWasItCopy('  ').body, 'Rate last night’s wine while you remember it.')
})
