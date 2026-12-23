import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { FREE_AI_SCANS, GUEST_AI_SCANS, freeAiScansFor } from '../supabase/functions/_shared/scanQuota'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

const { guestNudgeDue, GUEST_NUDGE_EVERY, GUEST_NUDGE_FROM } = await import('../src/lib/guestNudge')
const { answerGuestCarryOver, clearGuestCarryOver, offerGuestCarryOver, saveGuestCarryOver } = await import('../src/lib/guestCarryOver')

beforeEach(() => store.clear())

test('guests get fewer free scans than saved accounts', () => {
  assert.equal(freeAiScansFor(true), GUEST_AI_SCANS)
  assert.equal(freeAiScansFor(false), FREE_AI_SCANS)
  assert.ok(GUEST_AI_SCANS < FREE_AI_SCANS)
})

test('the cellar nudge waits for a few wines and backs off after Not now', () => {
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM - 1, 0, null), false)
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM, 0, null), true)
  assert.equal(guestNudgeDue(4, 0, 3), false)
  assert.equal(guestNudgeDue(3 + GUEST_NUDGE_EVERY, 0, 3), true)
})

const wine = { id: 'old', name: 'A', withFriendIds: ['x'] } as never

test('carried-over wines go to a different account, with ids that stay, until it answers (#452)', () => {
  saveGuestCarryOver('guest', [wine])
  assert.equal(offerGuestCarryOver('guest'), null)
  const first = offerGuestCarryOver('other', () => 'new')
  assert.deepEqual(first?.map((w) => [w.id, w.withFriendIds]), [['new', []]])
  assert.deepEqual(offerGuestCarryOver('other', () => 'newer')?.map((w) => w.id), ['new'], 'offered again with the same ids')
  assert.equal(offerGuestCarryOver('third'), null, 'kept for the account it was offered to')
  answerGuestCarryOver('other')
  assert.equal(offerGuestCarryOver('other'), null)
})

test('one guest saving their account leaves the wines of another alone (#452)', () => {
  saveGuestCarryOver('first', [wine])
  saveGuestCarryOver('second', [wine])
  clearGuestCarryOver('second')
  assert.equal(offerGuestCarryOver('other', () => 'new')?.length, 1)
  clearGuestCarryOver()
  assert.equal(offerGuestCarryOver('other'), null)
})
