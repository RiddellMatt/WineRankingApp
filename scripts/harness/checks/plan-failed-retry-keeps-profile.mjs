import assert from 'node:assert/strict'
import { DOWN, holdReads, later, planServer, withApp } from '../check-helpers.mjs'

export const name = 'plan: a failed retry keeps a profile that arrived another way (#462)'

export const check = async () => {
  const server = planServer('pro')
  const held = holdReads(server)
  const changed = (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent('decanti:profile-changed')))
  const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    const name = async () => {
      await page.locator('.tabs-dock button').last().click()
      await page.getByRole('button', { name: /Edit profile|Account/ }).first().click()
      return page.getByLabel('Display name').inputValue()
    }
    const real = await name()
    for (const retryInFlight of [false, true]) {
      server.down = DOWN
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      server.down = undefined
      if (retryInFlight) {
        held.at(1, DOWN)
        await comeBack(page)
        await held.asked
      }
      await changed(page)
      await later(1000)
      if (retryInFlight) held.release()
      else {
        server.down = DOWN
        await comeBack(page)
      }
      await later(1000)
      assert.equal(await name(), real, retryInFlight ? 'the retry that was waiting' : 'a later return')
      server.down = undefined
    }
  })
}
