import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { SETTINGS, TOKEN, UNREACHABLE_CELLAR, deleteWine, later, outbox, recordData, savedRefreshToken, savedUser, segments, shownCellar, skipAhead, tab, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'the token runs out while the app is open: nothing is sent whatever is tapped, and it goes on once renewed (#452 B7)'

export const check = async () => {
  await Promise.all(['guest', 'free', 'pro'].map(async (account) => {
    let down = false
    const fail = () => (down ? { status: 503, body: {} } : undefined)
    await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
      const cellar = await shownCellar(page)
      const saved = await savedRefreshToken(page)
      down = true
      const sent = recordData(page)
      await skipAhead(page, 25 * 3_600_000)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      // At once, before the app has noticed.
      await deleteWine(page, 'Barolo Riserva')
      await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 45_000 })
      for (const name of ['Social', 'Add', 'Stats', 'More', 'Cellar']) {
        await tab(page, name)
        await later(300)
      }
      await page.evaluate(() => { for (const name of ['focus', 'online']) dispatchEvent(new Event(name)) })
      // auth-js gives up a renewal after 30 seconds, and supabase-js then falls back to the public key.
      await later(35_000)
      assert.deepEqual([whatOf(sent), await savedRefreshToken(page), await savedUser(page)], [[], saved, USER_ID], account)
      assert.deepEqual(await outbox(page), ['delete 22222222-0000-4000-8000-000000000001'])
      assert.equal((await segments(page))[0], cellar.counts[0].replace(/\d+/, (n) => n - 1))
      down = false
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
      await later(1000)
      assert.deepEqual([await outbox(page), whatOf(sent).filter((what) => what.startsWith('DELETE'))], [[], ['DELETE /rest/v1/wines']], account)
    })
  }))
}
