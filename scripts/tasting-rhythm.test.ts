import assert from 'node:assert/strict'
import test from 'node:test'
import { computeTastingRhythm, rhythmLabel } from '../src/lib/tastingRhythm.ts'
import type { Wine } from '../src/types.ts'

// Thursday 10 December 2026; its week starts Monday 7 December.
const NOW = new Date(2026, 11, 10, 12)

let id = 0
const pad = (n: number) => String(n).padStart(2, '0')
/** A tasting the given number of weeks before this week, on that week's Tuesday. */
function tastedWeeksAgo(weeks: number, extra: Partial<Wine> = {}): Wine {
  const d = new Date(2026, 11, 8 - weeks * 7)
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return {
    id: String(++id), name: 'W', winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
    ratingEnjoyment: 7, ratingValue: null, rating: 7, notes: '', purchasedAt: '', price: null, taste: {},
    triedOn: day, addedAt: d.getTime(), ...extra,
  } as Wine
}

const rhythm = (wines: Wine[], now = NOW) => computeTastingRhythm(wines, now)

test('consecutive weeks add up, this week included', () => {
  const r = rhythm([0, 1, 2, 3].map((w) => tastedWeeksAgo(w)))
  assert.equal(r.weeks, 4)
  assert.equal(r.activeThisWeek, true)
  assert.equal(r.atRisk, false)
  assert.equal(rhythmLabel(r), '4-week streak')
  assert.deepEqual(r.recent, ['missed', 'missed', 'missed', 'missed', 'active', 'active', 'active', 'active'])
})

test('one missed week is forgiven, two end the run', () => {
  assert.equal(rhythm([0, 2, 3].map((w) => tastedWeeksAgo(w))).weeks, 3)
  assert.equal(rhythm([0, 3, 4].map((w) => tastedWeeksAgo(w))).weeks, 1)
})

test('this week stays open until it ends', () => {
  const r = rhythm([1, 2].map((w) => tastedWeeksAgo(w)))
  assert.equal(r.weeks, 2)
  assert.equal(r.atRisk, false)
  assert.equal(r.recent.at(-1), 'current')
})

test('after a missed week, this week is the last chance', () => {
  const r = rhythm([2, 3].map((w) => tastedWeeksAgo(w)))
  assert.equal(r.weeks, 2)
  assert.equal(r.atRisk, true)
  assert.equal(rhythmLabel(r), '2-week streak · due this week')
  assert.equal(rhythm([3, 4].map((w) => tastedWeeksAgo(w))).weeks, 0)
})

test('saving a wine to try and later pours count, without drinking a new bottle', () => {
  const saved = { ...tastedWeeksAgo(0), status: 'wishlist', triedOn: null } as Wine
  const poured = tastedWeeksAgo(5, { pours: [{ triedOn: tastedWeeksAgo(1).triedOn }] } as Partial<Wine>)
  assert.equal(rhythm([saved, poured]).weeks, 2)
})

test('weeks start on Monday', () => {
  const sunday = { ...tastedWeeksAgo(0), triedOn: '2026-12-06' } as Wine
  // Sunday 6 December is last week, so this week is still open.
  const r = rhythm([sunday], new Date(2026, 11, 7, 9))
  assert.equal(r.activeThisWeek, false)
  assert.equal(r.weeks, 1)
})

test('an empty cellar invites a first week', () => {
  const r = rhythm([])
  assert.equal(r.weeks, 0)
  assert.equal(rhythmLabel(r), 'Log or save a wine to start a weekly streak')
})
