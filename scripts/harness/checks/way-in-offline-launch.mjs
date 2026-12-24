import assert from 'node:assert/strict'
import { APP_ONLY, OFFLINE, WAYS_IN, countSignIns, expectNotice, later, notice, tap, text, withApp } from '../check-helpers.mjs'

export const name = 'way in, offline launch: a message only after a tap, it clears by itself, then one tap makes one guest (#428)'

export const check = () => Promise.all([
  withApp({ account: 'signed-out', offline: true }, async (page) => {
    const sent = countSignIns(page)
    assert.equal(await notice(page), '')
    assert.equal(await page.locator('.auth-config-error').count(), 0)
    for (const button of WAYS_IN) await expectNotice(page, button, OFFLINE)
    assert.ok(await page.locator('.offline-banner').isVisible())
    await page.context().setOffline(false)
    const start = Date.now()
    await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
    assert.ok(Date.now() - start < 6000)
    await later(1500)
    assert.deepEqual(sent, [], 'reconnecting alone signs nobody in')
    assert.ok(await page.locator('.auth-choices').isVisible())
    for (const button of WAYS_IN.slice(0, 2)) {
      await tap(page, button)
      await page.locator('.form-error').filter({ hasText: APP_ONLY }).waitFor()
    }
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor()
    assert.deepEqual(sent, ['/auth/v1/signup'])
    assert.match(await text(page), /Tried \(0\)/)
  }),
  // Offline after launch; then a tap straight after reconnecting, before the message has cleared.
  withApp({ account: 'signed-out' }, async (page) => {
    const sent = countSignIns(page)
    await page.context().setOffline(true)
    await later(300)
    assert.equal(await notice(page), '')
    await expectNotice(page, WAYS_IN[2], OFFLINE)
    await page.evaluate(() => { window.addEventListener('online', (event) => event.stopImmediatePropagation(), true) })
    await page.context().setOffline(false)
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor()
    assert.deepEqual(sent, ['/auth/v1/signup'])
  }),
])
