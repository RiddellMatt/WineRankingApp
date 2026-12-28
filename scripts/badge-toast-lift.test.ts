import assert from 'node:assert/strict'
import test from 'node:test'
import { badgeToastLiftPx } from '../src/lib/badgeToastLift'

// 375×667 with the iOS tab bar, as the render harness lays it out (#800).
const REST = { top: 432, bottom: 501 }
const PILL = { top: 453, bottom: 506 }
const MESSAGE = { top: 379, bottom: 445 }

test('nothing under it: the badge toast stays where it is', () => {
  assert.equal(badgeToastLiftPx(REST, [], 0), 0)
})

test('it stands 8px above the pill, or above the message on the pill, in any order', () => {
  assert.equal(REST.bottom - badgeToastLiftPx(REST, [PILL], 0), PILL.top - 8)
  assert.equal(REST.bottom - badgeToastLiftPx(REST, [PILL, MESSAGE], 0), MESSAGE.top - 8)
  assert.equal(REST.bottom - badgeToastLiftPx(REST, [MESSAGE, PILL], 0), MESSAGE.top - 8)
})

test('a message it only meets once raised above the pill raises it again', () => {
  const rest = { top: 440, bottom: 510 }
  const message = { top: 380, bottom: 430 }
  assert.equal(badgeToastLiftPx(rest, [message], 0), 0)
  assert.equal(rest.bottom - badgeToastLiftPx(rest, [message, PILL], 0), message.top - 8)
})

test('a message or pill at the top of the screen moves nothing', () => {
  assert.equal(badgeToastLiftPx(REST, [{ top: 8, bottom: 61 }, { top: 69, bottom: 135 }], 0), 0)
})

test('never under the status bar', () => {
  const tall = { top: 150, bottom: 501 }
  assert.equal(badgeToastLiftPx(tall, [PILL, MESSAGE], 20), 130)
  assert.equal(badgeToastLiftPx({ top: 10, bottom: 501 }, [PILL], 20), 0)
})
