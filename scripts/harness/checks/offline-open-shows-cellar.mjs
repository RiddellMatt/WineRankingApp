import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { assertClearOfTabBar, expireSession } from '../index.mjs'
import { OFFLINE_CELLAR, later, launchOf, looks, recordData, savedCopy, savedUser, shownCellar, watchLaunch, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'offline open: a guest, free and Pro account show every saved wine within 1.5 seconds, never the welcome screen, three times over, and send nothing (#452 B1, B3, B4, B7)'

export const check = async () => {
  for (const look of looks) {
    await Promise.all(['guest', 'free', 'pro'].map((account) => withApp({ account, tabBar: 'ios', ...look }, async (page) => {
      const name = `${account} ${Object.values(look).join(' ')}`
      const cellar = await shownCellar(page)
      const copy = await savedCopy(page)
      await watchLaunch(page)
      const sent = recordData(page, { fromNextLoad: true })
      await expireSession(page)
      await page.context().setOffline(true)
      for (let launch = 1; launch <= 3; launch++) {
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await page.locator('.cellar-load-error').filter({ hasText: OFFLINE_CELLAR }).waitFor()
        assert.deepEqual(await shownCellar(page), cellar, name)
        await later(3000)
        const { wines, seen } = await launchOf(page)
        assert.ok(wines < 1500, `${name}: ${Math.round(wines)}ms`)
        assert.deepEqual(seen, ['.cellar-load-error'], `${name}: nothing else was ever drawn`)
        assert.deepEqual([whatOf(sent), await savedCopy(page), await savedUser(page)], [[], copy, USER_ID], name)
      }
      for (const part of ['.cellar-load-error p', '.cellar-load-error button']) await assertClearOfTabBar(page.locator(part).first())
      assert.equal(await page.locator('.offline-banner').count(), 0, `${name}: one message, not two`)
    })))
  }
}
