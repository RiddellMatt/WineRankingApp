import assert from 'node:assert/strict'
import { createBackend, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { ACCOUNT_STAYS, DEAD, EMAIL_FORMS, GUEST_STAYS, LEAVE, PASSWORD_SIGN_IN, countEmail, fillEmail, later, renewing, savedRefreshToken, savedUser, shownCellar, skipAhead, submit, withApp } from '../check-helpers.mjs'
import { loadedCellar, welcomeWithSaved } from '../settled.mjs'

export const name = 'email at once after reconnecting: the saved account opens with a toast, or a dead one gives way (#452)'

export const check = async () => {
  for (const [account, words] of [['guest', GUEST_STAYS], ['free', ACCOUNT_STAYS]]) {
    await Promise.all(EMAIL_FORMS.map(async (button) => {
      // Held back until the submit, so the app doesn't open by itself first.
      let hold = false
      await withApp({ account, emailAccount: 'pro', routes: renewing(() => (hold ? null : undefined)) }, async (page) => {
        const cellar = await shownCellar(page)
        const sent = countEmail(page)
        hold = true
        await welcomeWithSaved(page)
        await fillEmail(page, button)
        await page.context().setOffline(false)
        await later(300)
        hold = false
        await skipAhead(page, 90_000, '.auth-submit')
        await page.locator('.toast').filter({ hasText: words }).waitFor({ timeout: 20_000 })
        await page.locator('.tabs-dock').waitFor()
        assert.deepEqual([sent, await savedUser(page)], [[], USER_ID], `${account}, ${button}`)
        assert.deepEqual(await loadedCellar(page), cellar)
      })
    }))
  }
  // The same on the phone's own clock, while the app still remembers failing without a connection: 4s into the
  // launch it is between two tries, 32s in it has given up for a minute.
  await Promise.all([['guest', GUEST_STAYS], ['free', ACCOUNT_STAYS]].flatMap(([account, words]) => [4000, 32_000].map(async (offlineFor) => {
    let running = 0
    let most = 0
    const { session } = createBackend({ account })
    // Slow enough for two renewals at once to show.
    const slow = renewing(async () => {
      most = Math.max(most, ++running)
      await later(400)
      running--
      return { status: 200, body: session() }
    })
    await withApp({ account, emailAccount: 'pro', routes: slow }, async (page) => {
      const name = `${account}, ${offlineFor / 1000}s offline`
      const sent = countEmail(page)
      await welcomeWithSaved(page)
      await fillEmail(page)
      await later(offlineFor)
      let renewals = 0
      const old = await savedRefreshToken(page)
      page.on('request', (request) => { if (request.url().includes('grant_type=refresh_token') && request.postDataJSON()?.refresh_token === old) renewals++ })
      most = 0
      await page.context().setOffline(false)
      await submit(page)
      const toast = page.locator('.toast').filter({ hasText: words })
      await toast.waitFor({ timeout: 4000 })
      await page.locator('.tabs-dock').waitFor()
      assert.deepEqual([sent, await savedUser(page), renewals, most], [[], USER_ID, 1, 1], name)
      assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, name)
      // Long enough to read, or until OK. Any other toast is as short as before.
      await later(10_000)
      assert.ok(await toast.isVisible(), `${name}: still there after 10 seconds`)
      await toast.getByRole('button', { name: 'Dismiss' }).click()
      await toast.waitFor({ state: 'detached', timeout: 1000 })
      await page.locator('.cellar-share-top button').click()
      const other = page.locator('.toast').filter({ hasText: 'Copied your top list.' })
      await other.waitFor()
      await later(3500)
      assert.ok(await other.isVisible())
      await other.waitFor({ state: 'detached', timeout: 2000 })
    })
  })))
  let dead = false
  await withApp({ account: 'guest', emailAccount: 'pro', routes: renewing(() => (dead ? DEAD : undefined)) }, async (page) => {
    const sent = countEmail(page)
    await welcomeWithSaved(page)
    await fillEmail(page)
    dead = true
    await page.context().setOffline(false)
    await submit(page)
    await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
    assert.deepEqual([sent, await savedUser(page), await page.locator('.toast').count()], [[PASSWORD_SIGN_IN], SECOND_USER_ID, 0])
  })
}
