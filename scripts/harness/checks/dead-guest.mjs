import assert from 'node:assert/strict'
import { createBackend, SECOND_USER_ID } from '../backend.mjs'
import { DEAD, SIGN_UP, WAYS_IN, fillEmail, later, notice, recordData, renewing, reopenLater, saveWine, segments, submit, tap, typeWine, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'a dead guest: the welcome screen says so once nothing is open, and the next account is offered every wine until it answers (#452 B16)'

export const check = async () => {
  const GONE = "We couldn't reopen your guest account. Your wines are still on this phone. Sign in or try Decanti and we'll offer to bring them over."
  await Promise.all(['email', 'guest'].map(async (next) => {
    let dead = false
    const routes = renewing(() => (dead ? DEAD : undefined))
    if (next === 'guest') {
      routes[SIGN_UP] = () => {
        const session = createBackend({ account: 'signed-out', userId: SECOND_USER_ID }).session()
        return { status: 200, body: { ...session, user: { ...session.user, email: '', is_anonymous: true, app_metadata: {} } } }
      }
    }
    await withApp({ account: 'guest', emailAccount: 'signed-out', routes }, async (page) => {
      await reopenLater(page)
      await typeWine(page, 'Offline Gamay')
      await saveWine(page)
      await typeWine(page, 'Half typed')
      const sent = recordData(page)
      dead = true
      await page.context().setOffline(false)
      await page.waitForFunction(() => !Object.keys(localStorage).some((name) => name.endsWith('-auth-token')), undefined, { timeout: 60_000 })
      await later(1500)
      assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Half typed', 'the open form stays')
      await page.locator('.wine-form-submit').click()
      await page.locator('.rank-reveal-panel').getByRole('button').last().click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      assert.equal(await notice(page), GONE)
      assert.deepEqual(whatOf(sent), [])
      await page.reload()
      await page.locator('.auth-notice p').waitFor()
      assert.equal(await notice(page), GONE, 'still said after a relaunch')
      if (next === 'email') {
        await fillEmail(page)
        await submit(page)
      } else await tap(page, WAYS_IN[2])
      const offer = page.getByRole('dialog', { name: 'Bring your wines with you?' })
      await offer.waitFor({ timeout: 15_000 })
      assert.match(await offer.innerText(), /\b6\b/, 'the 4 saved wines and both added offline')
      await page.reload()
      await offer.waitFor({ timeout: 15_000 })
      if (next === 'email') {
        await offer.getByRole('button', { name: /^(Add|Bring|Upload)/ }).first().click()
        await offer.waitFor({ state: 'detached' })
        await page.waitForFunction(() => /Tried \(5\)/.test(document.body.innerText))
        assert.deepEqual(await segments(page), ['Tried (5)', 'Want to try (1)'])
      } else {
        await offer.getByRole('button', { name: 'Not now' }).click()
        await offer.waitFor({ state: 'detached' })
      }
      await page.reload()
      await page.locator('.tabs-dock').waitFor()
      await later(2500)
      assert.equal(await offer.count(), 0, 'answered')
    })
  }))
}
