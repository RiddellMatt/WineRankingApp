import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { assertNeverFree, assertProEverywhere, clockStarted, relaunch, savedPlan, watchForFree, withApp } from '../check-helpers.mjs'

export const name = 'plan, offline: Pro stays Pro on every screen and relaunch, and nothing free is ever drawn (#462)'

export const check = async () => {
  const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => ({ size, theme })))
  await Promise.all(looks.map((look) => withApp({ account: 'pro', ...look }, async (page) => {
    await watchForFree(page)
    const before = await savedPlan(page)
    await page.context().setOffline(true)
    await relaunch(page)
    await assertNeverFree(page)
    const started = await clockStarted(page)
    await relaunch(page)
    await clockStarted(page, 2)
    const { flag, plan } = await savedPlan(page)
    assert.equal(flag, 'active')
    assert.deepEqual([plan.accountId, plan.paid, plan.unconfirmedOpens], [USER_ID, true, 2])
    assert.equal(plan.unconfirmedSince, started, "the second launch doesn't restart the 7 days")
    await assertProEverywhere(page, 'Saved on this phone')
    assert.deepEqual([before.flag, before.plan.accountId, before.plan.paid, before.plan.unconfirmedSince], ['active', USER_ID, true, null])
  })))
}
