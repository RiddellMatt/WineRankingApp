import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stopIfCancelled, withTimeLimit } from '../src/lib/timeLimit.ts'

test('a send with no answer is cancelled and fails as a dropped connection does (#525)', async () => {
  let signal: AbortSignal | undefined
  const never = withTimeLimit(20, (given) => {
    signal = given
    return new Promise(() => {})
  })
  await assert.rejects(never, new TypeError('Failed to fetch'))
  assert.equal(signal?.aborted, true)
  assert.throws(() => stopIfCancelled(signal), TypeError)
})

test('an answer in time is passed on, and nothing is cancelled after it (#525)', async () => {
  let signal: AbortSignal | undefined
  assert.equal(await withTimeLimit(20, async (given) => ((signal = given), 'saved')), 'saved')
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(signal?.aborted, false)
  stopIfCancelled(signal)
  await assert.rejects(withTimeLimit(20, async () => Promise.reject(new Error('refused'))), /refused/)
})
