import assert from 'node:assert/strict'
import { DOWN, OFFLINE_CELLAR, clockStarted, isFree, isPro, later, planServer, relaunch, savedPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: back online, "Try again" or back in the app, the profile loads without a relaunch (#462)'

export const check = async () => {
  const online = (page) => page.context().setOffline(false)
  const tryAgain = (page) => page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
  const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const cases = [online, tryAgain, comeBack].flatMap((how) => [true, false].map((pro) => ({ how, pro })))
  await Promise.all(cases.map(async ({ how, pro }) => {
    const server = planServer('pro')
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      if (how === online) await page.context().setOffline(true)
      else server.down = DOWN
      await relaunch(page, how === online ? OFFLINE_CELLAR : "Couldn't reach your account.")
      await isPro(page)
      await clockStarted(page)
      // Wrongly free on this phone, or Pro that ended meanwhile.
      if (pro) {
        await page.evaluate(() => localStorage.removeItem('decanti.pro.v1'))
        await relaunch(page, how === online ? OFFLINE_CELLAR : "Couldn't reach your account.")
        await isFree(page)
      } else server.set({ is_pro: false })
      server.down = undefined
      await how(page)
      if (!pro) return isFree(page)
      await isPro(page)
      const { flag, plan } = await savedPlan(page)
      assert.equal(flag, 'active')
      assert.deepEqual([plan.unconfirmedSince, plan.unconfirmedOpens], [null, 0], 'the 7 days are cleared')
      // Loaded: coming back again asks nothing more.
      await later(1000)
      const reads = server.reads
      await comeBack(page)
      await later(500)
      assert.equal(server.reads, reads)
    })
  }))
}
