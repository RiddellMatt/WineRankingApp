import assert from 'node:assert/strict'
import { OFFLINE, SETTINGS, WAYS_IN, countSignIns, expectNotice, later, notice, tap, withApp } from '../check-helpers.mjs'

export const name = 'way in, online but unreachable: dropped, 5xx, 429 and an answer slower than 8s all give the message (#428)'

export const check = async () => {
  const answers = { dropped: () => null, 503: () => ({ status: 503, body: {} }), 429: () => ({ status: 429, body: {} }), slow: () => later(20_000).then(() => null) }
  await Promise.all(Object.values(answers).map(async (answer) => {
    let up = true
    await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (up ? { status: 200, body: {} } : answer()) } }, async (page) => {
      const sent = countSignIns(page)
      up = false
      await expectNotice(page, WAYS_IN[2], OFFLINE)
      assert.equal(await page.evaluate(() => navigator.onLine), true)
      assert.deepEqual(sent, [])
      // Changing to email clears it; the server coming back clears it without an online event.
      await tap(page, 'Continue with email')
      assert.equal(await notice(page), '')
      await expectNotice(page, WAYS_IN[0], OFFLINE)
      up = true
      await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
      assert.deepEqual(sent, [])
    })
  }))
}
