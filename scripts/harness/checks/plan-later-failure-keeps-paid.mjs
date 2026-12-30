import assert from 'node:assert/strict'
import { DOWN, RUN_OUT, assertConfirmed, holdReads, isPro, later, openEditProfile, planServer, setPlan, withApp } from '../check-helpers.mjs'
import { closeApp } from '../settled.mjs'

export const name = 'plan: a later step that fails takes nothing back, nor does it undo a name saved meanwhile (#475)'

export const check = async () => {
  await Promise.all([DOWN, null].flatMap((down) => [true, false].map(async (rename) => {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      const open = await closeApp(page)
      await setPlan(page, RUN_OUT)
      held.at(2)
      await open()
      await held.asked
      await isPro(page)
      const input = await openEditProfile(page)
      await input.waitFor()
      assert.equal(await input.inputValue(), 'Harper Ness')
      if (rename) {
        await input.fill('Harper New')
        await page.locator('.account-profile-form button[type="submit"]').click()
        await page.getByText('Display name saved.').waitFor()
      }
      server.down = down
      await held.release(true)
      // The client asks again a few times before it calls a dropped request failed.
      await later(down ? 1000 : 10_000)
      await isPro(page)
      await assertConfirmed(page)
      await page.locator('.tabs-dock button').first().click()
      assert.equal(await (await openEditProfile(page)).inputValue(), rename ? 'Harper New' : 'Harper Ness')
    })
  })))
}
