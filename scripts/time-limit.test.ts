import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NoAnswerError, photoWaitMs, stopIfCancelled, withTimeLimit } from '../src/lib/timeLimit.ts'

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('the limit is on the silence: a send that goes on getting answers may take longer than it (#580)', async () => {
  const slow = withTimeLimit(60, async (signal, waitAgain) => {
    for (let photo = 0; photo < 4; photo++) {
      waitAgain()
      await wait(30)
      stopIfCancelled(signal)
    }
    return 'saved'
  })
  assert.equal(await slow, 'saved')
})

test('a send that got one answer and then none ends, and asking for more time after that changes nothing (#580)', async () => {
  let signal: AbortSignal | undefined
  let more = () => {}
  const stuck = withTimeLimit(20, async (given, waitAgain) => {
    signal = given
    more = waitAgain
    waitAgain(40)
    await wait(30)
    waitAgain()
    return new Promise(() => {})
  })
  await assert.rejects(stuck, NoAnswerError)
  assert.equal(signal?.aborted, true)
  more()
  await wait(40)
})

test('a photo gets 30 seconds, and the time its size needs at 3 kB a second (#580)', () => {
  const photo = (bytes: number) => `data:image/jpeg;base64,${'A'.repeat((bytes * 4) / 3)}`
  assert.deepEqual([300, 90_000, 300_000].map((bytes) => Math.round(photoWaitMs(photo(bytes)) / 1000)), [30, 60, 130])
})
