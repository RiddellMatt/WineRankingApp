import assert from 'node:assert/strict'
import { DOWN, PROFILES, clockStarted, comeBack, goOnline, later, planServer, relaunch, savedPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: trying again in one open still counts it once (#462)'

export const check = async () => {
  const server = planServer('pro')
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    server.down = DOWN
    await relaunch(page, "Couldn't reach your account.")
    const started = await clockStarted(page)
    const tryAgain = () => page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
    for (const again of [comeBack, goOnline, tryAgain, comeBack]) {
      const asked = page.waitForRequest((request) => request.method() === 'GET' && request.url().includes(PROFILES))
      await again(page)
      await asked
      await later(1000)
      const { plan } = await savedPlan(page)
      assert.deepEqual([plan.unconfirmedSince, plan.unconfirmedOpens], [started, 1])
    }
    await relaunch(page, "Couldn't reach your account.")
    assert.equal(await clockStarted(page, 2), started)
  })
}
