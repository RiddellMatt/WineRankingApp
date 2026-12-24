import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { isPro, later, savedPlan, signIn, signOut, twoAccounts, withApp } from '../check-helpers.mjs'

export const name = "plan: one account's Pro is never shown to the next, from its first frame (#462)"

export const check = async () => {
  const phone = twoAccounts()
  await withApp({ account: 'pro', routes: phone.routes }, async (page) => {
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    phone.other = true
    // Every plan the Stats tab is ever drawn with.
    await page.evaluate(() => {
      window.statsSeen = []
      new MutationObserver(() => {
        const tab = document.querySelector('.tabs-dock [aria-label^="Stats"]')?.ariaLabel
        if (tab && window.statsSeen.at(-1) !== tab) window.statsSeen.push(tab)
      }).observe(document, { childList: true, subtree: true, attributes: true })
    })
    await signIn(page)
    await later(1500)
    assert.deepEqual(await page.evaluate(() => window.statsSeen), ['Stats (Pro feature)'])
    assert.equal((await savedPlan(page)).plan.accountId, USER_ID, "still the first account's")
    await page.context().setOffline(true)
    await page.reload()
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    await page.context().setOffline(false)
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    phone.other = false
    await signIn(page)
    await isPro(page)
  })
}
