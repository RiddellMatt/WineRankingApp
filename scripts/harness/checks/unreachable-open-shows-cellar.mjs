import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { expireSession } from '../index.mjs'
import { PROFILES, SETTINGS, TOKEN, UNREACHABLE_CELLAR, later, launchOf, recordData, reopenLater, savedUser, shownCellar, watchLaunch, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'connected but out of reach: the same within 4 seconds on a 503, a 429, a proxy page and no answer; a working launch shows neither (#452 B2, B4, B7)'

export const check = async () => {
  const failures = { 503: { status: 503, body: {} }, 429: { status: 429, body: { message: 'Too many requests' } }, 'a proxy page': { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }, dropped: null, hung: 'hung' }
  for (const account of ['guest', 'free', 'pro']) {
    await Promise.all(Object.entries(failures).map(([name, failure]) => {
      let down = false
      const fail = () => (!down ? undefined : failure === 'hung' ? new Promise(() => {}) : failure)
      // Everything on that network fails, not only signing in.
      const routes = Object.fromEntries([SETTINGS, TOKEN, PROFILES, '/rest/v1/wines'].map((path) => [path, fail]))
      return withApp({ account, routes }, async (page) => {
        const cellar = await shownCellar(page)
        await watchLaunch(page)
        const sent = recordData(page, { fromNextLoad: true })
        await reopenLater(page, () => { down = true })
        await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
        await page.locator('.wine-list .wine-name').first().waitFor()
        const { wines, seen } = await launchOf(page)
        assert.ok(wines < 4000, `${account}, ${name}: ${Math.round(wines)}ms`)
        assert.deepEqual(seen, ['.cellar-load-error'])
        assert.deepEqual(await shownCellar(page), cellar)
        await later(6000)
        assert.deepEqual([whatOf(sent), await savedUser(page)], [[], USER_ID], `${account}, ${name}`)
      })
    }))
    // The token still good, but nothing answers for the account.
    let hung = false
    const hang = () => (hung ? new Promise(() => {}) : undefined)
    await withApp({ account, routes: Object.fromEntries([SETTINGS, TOKEN, PROFILES, '/rest/v1/wines'].map((path) => [path, hang])) }, async (page) => {
      const cellar = await shownCellar(page)
      await watchLaunch(page)
      hung = true
      await page.reload()
      await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
      const { wines, seen } = await launchOf(page)
      assert.ok(wines < 4000, `${account}, good token: ${Math.round(wines)}ms`)
      assert.deepEqual(seen, ['.cellar-load-error'])
      assert.deepEqual(await shownCellar(page), cellar)
    })
    // Working: with a good token and one that ran out, even with a renewal that takes a second.
    for (const expired of [false, true]) {
      const { session } = createBackend({ account })
      await withApp({ account, routes: { [TOKEN]: async () => (await later(1000), { status: 200, body: session() }) } }, async (page) => {
        const cellar = await shownCellar(page)
        await watchLaunch(page)
        if (expired) await expireSession(page)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(3000)
        assert.deepEqual((await launchOf(page)).seen, [], `${account}: a working launch looks as before`)
        assert.deepEqual(await shownCellar(page), cellar)
      })
    }
  }
}
