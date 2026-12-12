import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dinnerNudgeDue, normalizeTimeZone } from '../supabase/functions/_shared/dinnerNudge.ts'

// Friday 2026-12-18.
test('due at 6pm Friday local time', () => {
  // 18:30 in New York is 23:30 UTC.
  assert.equal(dinnerNudgeDue('America/New_York', new Date('2026-12-18T23:30:00Z'), null), '2026-12-18')
  // 18:05 in Sydney (UTC+11 in December) is 07:05 UTC.
  assert.equal(dinnerNudgeDue('Australia/Sydney', new Date('2026-12-18T07:05:00Z'), null), '2026-12-18')
})

test('not due at other hours or days', () => {
  assert.equal(dinnerNudgeDue('America/New_York', new Date('2026-12-18T22:30:00Z'), null), null)
  assert.equal(dinnerNudgeDue('America/New_York', new Date('2026-12-19T23:30:00Z'), null), null)
})

test('only once per Friday', () => {
  assert.equal(dinnerNudgeDue('America/New_York', new Date('2026-12-18T23:30:00Z'), '2026-12-18'), null)
  assert.equal(dinnerNudgeDue('America/New_York', new Date('2026-12-18T23:30:00Z'), '2026-12-11'), '2026-12-18')
})

test('needs a real time zone', () => {
  assert.equal(dinnerNudgeDue(null, new Date('2026-12-18T23:30:00Z'), null), null)
  assert.equal(normalizeTimeZone('Mars/Olympus'), null)
  assert.equal(normalizeTimeZone("x'; drop table"), null)
  assert.equal(normalizeTimeZone(' Europe/London '), 'Europe/London')
})
