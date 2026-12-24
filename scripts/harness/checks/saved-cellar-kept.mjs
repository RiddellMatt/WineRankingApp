import assert from 'node:assert/strict'
import { savedCopy, shownCellar, withApp } from '../check-helpers.mjs'

export const name = 'saved cellar: an offline cold start, and one where the profile request fails, keep every wine and the saved copy'

export const check = async () => {
  for (const account of ['pro', 'free']) {
    for (const size of ['375x667', '430x932']) {
      for (const theme of ['red', 'white']) {
        const online = await withApp({ account, size, theme }, async (page) => ({ cellar: await shownCellar(page), copy: await savedCopy(page) }))
        const wines = JSON.parse(online.copy).length
        assert.ok(wines > 0)
        assert.equal(online.cellar.tried.length + online.cellar.wishlist.length, wines)

        const keepsWines = async (page, message) => {
          await page.locator('.cellar-load-error').filter({ hasText: message }).waitFor()
          assert.equal(await page.locator('.modal-backdrop').count(), 0, 'a sheet covers the wines')
          assert.deepEqual(await shownCellar(page), online.cellar)
          assert.equal(await savedCopy(page), online.copy, 'the saved copy changed')
        }
        const offline = "You're offline. Showing the wines saved on this phone."
        await withApp({ account, size, theme, offline: true }, async (page) => {
          await keepsWines(page, offline)
          for (let launch = 2; launch <= 3; launch++) {
            await page.reload()
            await keepsWines(page, offline)
          }
        })
        await withApp({ account, size, theme }, async (page) => {
          await page.route('**/rest/v1/profiles?*', (route) => route.request().method() === 'GET'
            ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { message: 'down' } })
            : route.fallback())
          await page.reload()
          await keepsWines(page, "Couldn't reach your account. Showing the wines saved on this phone.")
        })
      }
    }
  }
}
