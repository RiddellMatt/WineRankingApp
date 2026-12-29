// What is said about changes the account hasn't taken, and when they are tried again (#524).
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createRetries, RETRY_DELAYS_MS, showsUnsent, unsentMessage } from '../src/lib/unsentChanges.ts'

test('the line counts the changes, one or more', () => {
  assert.equal(unsentMessage(1), "1 change hasn't reached your account yet. It's saved on this phone.")
  assert.equal(unsentMessage(3), "3 changes haven't reached your account yet. They're saved on this phone.")
})

test('the line says when a missed purchase is what the changes wait for (#586)', () => {
  assert.equal(unsentMessage(1, true), "1 change is waiting for Pro to be linked. It's saved on this phone.")
  assert.equal(unsentMessage(3, true), "3 changes are waiting for Pro to be linked. They're saved on this phone.")
})

test('the line gives way to every message about the connection, and comes back after it', () => {
  const failing = { count: 2, signedIn: true, away: false, phoneOnline: true, cellarShown: true, cellarLoadFailed: false }
  assert.equal(showsUnsent(failing), true)
  for (const change of [{ count: 0 }, { signedIn: false }, { away: true }, { phoneOnline: false }, { cellarShown: false }, { cellarLoadFailed: true }]) {
    assert.equal(showsUnsent({ ...failing, ...change }), false, JSON.stringify(change))
  }
})

/** Retries whose sends start and fail at once, and the times they were sent at. */
function failing(t: TestContext, active = true) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const sent: number[] = []
  const retries = createRetries(() => {
    sent.push(Date.now() / 1000)
    retries.started(true)
    retries.ended(true)
  })
  retries.setActive(active)
  return { retries, sent, pass: (seconds: number) => t.mock.timers.tick(seconds * 1000) }
}

test('a failed send is tried again after 5 s, 15 s, 60 s, then every 5 minutes', (t) => {
  assert.deepEqual(RETRY_DELAYS_MS, [5_000, 15_000, 60_000, 300_000])
  const { retries, sent, pass } = failing(t)
  retries.started(false)
  retries.ended(true)
  pass(4)
  assert.deepEqual(sent, [])
  for (let s = 0; s < 1000; s++) pass(1)
  assert.deepEqual(sent, [5, 20, 80, 380, 680, 980])
})

test('a direct save that fails starts the same schedule', (t) => {
  const { retries, sent, pass } = failing(t)
  retries.failed()
  for (let s = 0; s < 100; s++) pass(1)
  assert.deepEqual(sent, [5, 20, 80])
})

test('a reconnect, a return or Try again starts the delays over', (t) => {
  const { retries, sent, pass } = failing(t)
  retries.failed()
  for (let s = 0; s < 30; s++) pass(1)
  assert.deepEqual(sent, [5, 20])
  retries.started(false)
  retries.ended(true)
  for (let s = 0; s < 25; s++) pass(1)
  assert.deepEqual(sent, [5, 20, 35, 50])
})

test('nothing is tried while hidden, offline or away, with nothing waiting, or during a send', (t) => {
  const { retries, sent, pass } = failing(t, false)
  retries.failed()
  pass(1000)
  assert.deepEqual(sent, [], 'inactive')
  retries.setActive(true)
  pass(4)
  retries.setActive(false)
  pass(1000)
  assert.deepEqual(sent, [], 'inactive again before it was due')
  retries.setActive(true)
  retries.started(false)
  pass(1000)
  assert.deepEqual(sent, [], 'a send is running')
  retries.ended(false)
  pass(1000)
  assert.deepEqual(sent, [], 'nothing waits')
})

test('wines held for Pro wait on the same schedule, and a try of theirs never starts it over (#877)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const sent: number[] = []
  const retries = createRetries(() => {
    sent.push(Date.now() / 1000)
    retries.started(true)
    retries.ended(true)
    // Their own try fails after the queue's.
    retries.wait()
  })
  retries.setActive(true)
  retries.wait()
  for (let s = 0; s < 400; s++) t.mock.timers.tick(1000)
  assert.deepEqual(sent, [5, 20, 80, 380])
})

test('no timer outlives the account', (t) => {
  const { retries, sent, pass } = failing(t)
  retries.failed()
  retries.reset()
  pass(1000)
  assert.deepEqual(sent, [])
})
