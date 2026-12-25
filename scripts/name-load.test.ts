// What Edit profile says when the name didn't load (#643). The screen itself: scripts/harness/checks/name-load-failed.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nameLoad, startedRead } from '../src/lib/nameLoad.ts'

test('a first load says nothing while it runs, or when it succeeds', () => {
  assert.equal(nameLoad(null, 'a'), 'waiting')
  assert.equal(nameLoad(startedRead(null, 'a'), 'a'), 'waiting')
  assert.equal(nameLoad({ userId: 'a', reading: false, failed: false }, 'a'), 'waiting')
})

test('a failed load says so, and keeps saying it through a retry that fails too', () => {
  const failed = { userId: 'a', reading: false, failed: true }
  assert.equal(nameLoad(failed, 'a'), 'failed')
  assert.equal(nameLoad(startedRead(failed, 'a'), 'a'), 'retrying')
  // Answered at once: the tap still shows.
  assert.equal(nameLoad(failed, 'a', true), 'retrying')
})

test('one account’s failure is never said of the next', () => {
  const failed = { userId: 'a', reading: false, failed: true }
  assert.equal(nameLoad(failed, 'b'), 'waiting')
  assert.equal(nameLoad(startedRead(failed, 'b'), 'b'), 'waiting')
  assert.equal(nameLoad(failed, null), 'waiting')
})
