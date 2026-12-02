// npx tsx --test scripts/pull-to-refresh.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PULL_MAX_PX,
  PULL_THRESHOLD_PX,
  postsAfterRefresh,
  pullGestureMove,
  pullOffset,
  pullReady,
  shouldArmPull,
} from '../src/lib/pullToRefresh.ts'

test('a downward pull grows the row until the cap', () => {
  assert.equal(pullOffset(0), 0)
  assert.equal(pullOffset(-40), 0)
  assert.ok(pullOffset(40) > 0)
  assert.ok(pullOffset(40) < 40)
  assert.equal(pullOffset(10_000), PULL_MAX_PX)
})

test('release refreshes only past the threshold', () => {
  assert.equal(pullReady(PULL_THRESHOLD_PX - 1), false)
  assert.equal(pullReady(PULL_THRESHOLD_PX), true)
})

test('the gesture arms at the top of the scroller', () => {
  assert.equal(shouldArmPull({ scrollTop: 0, refreshing: false, target: null }), true)
  assert.equal(shouldArmPull({ scrollTop: 1, refreshing: false, target: null }), true)
  assert.equal(shouldArmPull({ scrollTop: 24, refreshing: false, target: null }), false)
  assert.equal(shouldArmPull({ scrollTop: 0, refreshing: true, target: null }), false)
})

test('a pull while the list is scrolled, or a sideways move, does not take over', () => {
  assert.deepEqual(
    pullGestureMove({ tracking: true, scrollTop: 40, deltaX: 0, deltaY: 80 }),
    { tracking: false, offset: 0, blockScroll: false },
  )
  assert.deepEqual(
    pullGestureMove({ tracking: true, scrollTop: 0, deltaX: 48, deltaY: 10 }),
    { tracking: false, offset: 0, blockScroll: false },
  )
  const pulling = pullGestureMove({ tracking: true, scrollTop: 0, deltaX: 4, deltaY: 120 })
  assert.equal(pulling.tracking, true)
  assert.equal(pulling.blockScroll, true)
  assert.ok(pulling.offset >= PULL_THRESHOLD_PX)
})

test('a failed refresh keeps the posts already on screen', () => {
  const current = ['a', 'b']
  assert.deepEqual(postsAfterRefresh(current, { ok: false }), current)
  assert.deepEqual(postsAfterRefresh(current, { ok: true, posts: ['c'] }), ['c'])
  assert.deepEqual(postsAfterRefresh(current, { ok: true, posts: [] }), [])
})
