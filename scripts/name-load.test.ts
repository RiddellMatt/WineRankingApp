// What Edit profile says when the name didn't load (#643). The screen itself: scripts/harness/checks/name-load-failed.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answeredRead, nameLoad, startedRead, unansweredRead } from '../src/lib/nameLoad.ts'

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

test('a retry that never answers counts as failed, and can be tried again', () => {
  const held = unansweredRead(startedRead({ userId: 'a', reading: false, failed: true }, 'a'), 'a')
  assert.equal(nameLoad(held, 'a'), 'failed')
  const again = startedRead(held, 'a')
  assert.equal(nameLoad(again, 'a'), 'retrying')
  assert.equal(nameLoad(unansweredRead(again, 'a'), 'a'), 'failed')
  // Not for a load that has ended, another account’s, or none.
  const ended = { userId: 'a', reading: false, failed: false }
  assert.equal(unansweredRead(ended, 'a'), ended)
  const other = startedRead(null, 'b')
  assert.equal(unansweredRead(other, 'a'), other)
  assert.equal(unansweredRead(null, 'a'), null)
})

test('once a read of a retry answers, nothing says the name failed', () => {
  const retry = startedRead({ userId: 'a', reading: false, failed: true }, 'a')
  assert.equal(nameLoad(answeredRead(retry, 'a'), 'a', true), 'waiting')
  assert.equal(answeredRead(retry, 'b'), retry)
  assert.equal(answeredRead(null, 'a'), null)
})
