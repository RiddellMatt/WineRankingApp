import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { freeScansFor, scansGainedBySaving } from '../supabase/functions/_shared/scanQuota'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

const { guestNudgeDue, GUEST_NUDGE_EVERY, GUEST_NUDGE_FROM } = await import('../src/lib/guestNudge')
const { saveGuestCarryOver, takeGuestCarryOver } = await import('../src/lib/guestCarryOver')

beforeEach(() => store.clear())

test('guests get fewer free scans of each kind than saved accounts', () => {
  for (const kind of ['menu', 'label'] as const) {
    assert.ok(freeScansFor(kind, true) < freeScansFor(kind, false))
    assert.ok(scansGainedBySaving(kind) > 0)
  }
  // A guest can still try a wine-list scan before saving the account.
  assert.ok(freeScansFor('menu', true) > 0)
})

test('the cellar nudge waits for a few wines and backs off after Not now', () => {
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM - 1, 0, null), false)
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM, 0, null), true)
  assert.equal(guestNudgeDue(4, 0, 3), false)
  assert.equal(guestNudgeDue(3 + GUEST_NUDGE_EVERY, 0, 3), true)
})

const wine = { id: 'old', name: 'A', withFriendIds: ['x'] } as never

test('carried-over wines get new ids and only go to a different account', () => {
  saveGuestCarryOver('guest', [wine])
  assert.equal(takeGuestCarryOver('guest'), null)
  const carried = takeGuestCarryOver('other', () => 'new')
  assert.deepEqual(carried?.map((w) => [w.id, w.withFriendIds]), [['new', []]])
  assert.equal(takeGuestCarryOver('other'), null)
})
