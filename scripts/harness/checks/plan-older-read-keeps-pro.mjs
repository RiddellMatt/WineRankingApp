import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { DOWN, holdReads, isPro, later, planServer, relaunch, savedPlan, tap, withApp } from '../check-helpers.mjs'

export const name = "plan: a read that started before Pro was unlocked can't take it away again (#462)"

export const check = async () => {
  // The reload after the unlock answers, or fails too.
  for (const reloadFails of [false, true]) {
    const free = planServer('free')
    const held = holdReads(free)
    free.routes['POST /functions/v1/redeem-pro'] = () => {
      free.set({ is_pro: true })
      if (reloadFails) free.down = DOWN
      return { status: 200, body: { ok: true } }
    }
    await withApp({ account: 'free', routes: free.routes }, async (page) => {
      // A launch asks twice; the second answer, still free, is slow.
      held.at(2)
      await page.reload()
      await held.asked
      await page.locator('.tabs-dock button').last().click()
      await page.getByRole('button', { name: /Decanti Pro|Subscription/ }).first().click()
      await tap(page, 'Promo code')
      await page.getByLabel('Promo code').fill('HARNESS')
      await tap(page, 'Redeem')
      await page.getByText('Pro unlocked on your account.').waitFor()
      await isPro(page)
      held.release()
      await later(1000)
      await isPro(page)
      const { flag, plan } = await savedPlan(page)
      assert.equal(flag, 'active')
      assert.equal(plan.accountId, USER_ID)
      free.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      await isPro(page)
      // A current read that says free still downgrades at once.
      free.down = undefined
      free.set({ is_pro: false })
      await page.reload()
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      assert.equal((await savedPlan(page)).flag, null)
    })
  }
}
