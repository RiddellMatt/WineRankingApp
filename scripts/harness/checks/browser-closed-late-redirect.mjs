import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { finishSignIn } from '../index.mjs'
import { APPLE, GOOGLE, TAKEN, assertSaved, authState, cancelSignIn, countExchanges, openSaveSheet, refuseLogin, savedUser, shownCellar, startSignIn, tap, watchSignIn, withApp } from '../check-helpers.mjs'

export const name = 'a redirect that arrives after the browser was closed still signs in: guest saved once, sheet open or not, and welcome opens (#458)'

export const check = async () => {
  await Promise.all([
    ...[GOOGLE, APPLE].flatMap((button) => [false, true].map((left) => withApp({ account: 'guest', phone: 'android' }, async (page) => {
      const cellar = await shownCellar(page)
      const exchanged = countExchanges(page)
      await openSaveSheet(page)
      const before = await authState(page)
      await startSignIn(page, button)
      await cancelSignIn(page, before)
      if (left) await tap(page, 'Not now')
      await watchSignIn(page)
      await finishSignIn(page)
      await assertSaved(page, cellar, `${button}, left ${left}`)
      assert.equal(exchanged.length, 1)
    }))),
    withApp({ account: 'signed-out', emailAccount: 'pro', phone: 'android' }, async (page) => {
      const before = await authState(page)
      await startSignIn(page, GOOGLE)
      await cancelSignIn(page, before)
      await finishSignIn(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 5000 })
      await page.locator('.cellar-segment-btn').filter({ hasText: 'Tried (24)' }).waitFor()
      assert.equal(await savedUser(page), SECOND_USER_ID)
    }),
    // Signing in to the other account: the guest's wines are still offered there.
    ...[GOOGLE, APPLE].map((button) => withApp({ account: 'guest', emailAccount: 'pro', phone: 'android' }, async (page) => {
      await openSaveSheet(page)
      await startSignIn(page, button)
      const signInTitle = await refuseLogin(page, button)
      const before = await authState(page)
      await startSignIn(page, signInTitle)
      await cancelSignIn(page, before, [TAKEN])
      await finishSignIn(page)
      await page.getByText('Bring your wines with you?').waitFor({ timeout: 8000 })
      assert.equal(await savedUser(page), SECOND_USER_ID)
    })),
  ])
}
