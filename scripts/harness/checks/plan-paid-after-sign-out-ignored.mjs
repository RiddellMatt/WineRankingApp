import assert from 'node:assert/strict'
import { RUN_OUT, holdReads, later, savedPlan, setPlan, signIn, signOut, twoAccounts, withApp } from '../check-helpers.mjs'

export const name = 'plan: a paid answer that comes after signing out, or for the account before, changes nothing (#475)'

export const check = async () => {
  for (const next of [false, true]) {
    const phone = twoAccounts()
    const held = holdReads(phone)
    await withApp({ account: 'pro', routes: phone.routes }, async (page) => {
      await setPlan(page, RUN_OUT)
      held.at(1)
      await page.reload()
      await held.asked
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      if (next) {
        phone.other = true
        await signIn(page)
        await later(1000)
      }
      const before = await savedPlan(page)
      await held.release()
      await later(1500)
      assert.deepEqual(await savedPlan(page), before)
      if (next) {
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
        assert.equal(await page.getByRole('button', { name: 'Stats', exact: true }).count(), 0)
      } else assert.ok(await page.locator('.auth-choices').isVisible())
    })
  }
}
