import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { closeBrowser } from '../index.mjs'
import { APPLE, GOOGLE, SAVING, TAKEN, authState, cancelSignIn, later, openSaveSheet, refuseLogin, savedUser, shownCellar, startSignIn, tap, text, withApp } from '../check-helpers.mjs'

export const name = '"Sign in with …": closing the browser keeps the button, its place and its explanation, the guest and the wines, with no toast and no offer to bring them (#458, #482)'

export const check = async () => {
  await Promise.all([GOOGLE, APPLE].flatMap((button) => [100, 150].map((textScale) => withApp({ account: 'guest', emailAccount: 'pro', phone: 'android', textScale }, async (page) => {
    const cellar = await shownCellar(page)
    await openSaveSheet(page)
    await startSignIn(page, button)
    const signInTitle = await refuseLogin(page, button)
    const before = await authState(page)
    // Opened and closed twice: ready again each time.
    for (let i = 0; i < 2; i++) {
      const address = await startSignIn(page, signInTitle)
      assert.doesNotMatch(address, /link=1/)
      // While it connects, nothing moves and the explanation stays.
      const connecting = await authState(page)
      assert.deepEqual(connecting.messages, [TAKEN])
      assert.deepEqual(connecting.buttons.map(([, , top]) => top), before.buttons.map(([, , top]) => top))
      await cancelSignIn(page, before, [TAKEN])
    }
    await tap(page, 'Not now')
    await page.locator('.tabs-dock button').first().click()
    assert.deepEqual([await shownCellar(page), await savedUser(page)], [cellar, USER_ID])
    await page.reload()
    await page.locator('.tabs-dock').waitFor()
    await later(1500)
    assert.deepEqual(await shownCellar(page), cellar)
    assert.doesNotMatch(await text(page), /Bring your wines/)
  }))))

  // After a tap without signal, before or after the refusal: its message keeps hidden room, and closing the browser doesn't move the button either.
  await Promise.all([GOOGLE, APPLE].map((button) => withApp({ account: 'guest', phone: 'ios' }, async (page) => {
    const offlineTap = async (title, where) => {
      const message = page.locator(`${where} p`, { hasText: SAVING })
      await page.context().setOffline(true)
      await tap(page, title)
      await message.waitFor()
      await page.context().setOffline(false)
      await message.waitFor({ state: 'detached', timeout: 20_000 })
    }
    await openSaveSheet(page)
    await offlineTap(button, '.auth-notice')
    await startSignIn(page, button)
    // Closed first; the refusal comes late, and still turns the button.
    await closeBrowser(page)
    await page.locator('.auth-screen .oauth.google:enabled').waitFor({ timeout: 2000 })
    await refuseLogin(page, button)
    await tap(page, 'Not now')
    await openSaveSheet(page)
    await offlineTap(button, '.auth-notice')
    await startSignIn(page, button)
    const signInTitle = await refuseLogin(page, button)
    const before = await authState(page)
    await startSignIn(page, signInTitle)
    await cancelSignIn(page, before, [TAKEN, '']) // '' is the hidden room.
    await offlineTap(signInTitle, '.auth-taken')
    const after = await authState(page)
    await startSignIn(page, signInTitle)
    await cancelSignIn(page, after, [TAKEN])
  })))
}
