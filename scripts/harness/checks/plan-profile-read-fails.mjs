import assert from 'node:assert/strict'
import { DOWN, assertNeverFree, isFree, isPro, planServer, relaunch, savedPlan, watchForFree, withApp } from '../check-helpers.mjs'

export const name = 'plan, online: the same when the profile request fails or is dropped (#462)'

export const check = async () => {
  await Promise.all([DOWN, null].map(async (down) => {
    const server = planServer('pro')
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      await watchForFree(page)
      server.down = down
      await relaunch(page, down ? "Couldn't reach your account." : '')
      await assertNeverFree(page)
      await isPro(page)
      assert.equal((await savedPlan(page)).flag, 'active')
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.getByRole('button', { name: 'Mark as tried' }).first().click()
      await page.locator('.wine-form-modal').waitFor()
      await assertNeverFree(page)
    })
  }))
  // Free stays free, with nothing saved.
  const server = planServer('free')
  await withApp({ account: 'free', routes: server.routes }, async (page) => {
    server.down = DOWN
    await relaunch(page, "Couldn't reach your account.")
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
  })
}
