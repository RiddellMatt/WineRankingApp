import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { APPLE, GOOGLE, authState, cancelSignIn, countExchanges, openSaveSheet, saveSheet, savedUser, shownCellar, startSignIn, tap, withApp } from '../check-helpers.mjs'

export const name = 'save sheet: closing the browser without signing in makes it ready again within 2 seconds, silently, every time (#458)'

export const check = async () => {
  await Promise.all(['ios', 'android'].flatMap((phone) => [GOOGLE, APPLE].map((button) => withApp({ account: 'guest', phone }, async (page) => {
    const cellar = await shownCellar(page)
    const exchanged = countExchanges(page)
    // Every way out of the sheet, each after its own cancel.
    const box = () => page.locator('.auth-save-grabber').boundingBox()
    const waysOut = {
      'Not now': () => tap(page, 'Not now'),
      close: () => saveSheet(page).getByRole('button', { name: 'Close' }).click(),
      scrim: () => page.locator('.auth-save-scrim').click({ position: { x: 20, y: 20 } }),
      drag: async () => {
        const { x, y } = await box()
        await page.mouse.move(x + 5, y + 2)
        await page.mouse.down()
        await page.mouse.move(x + 5, y + 400, { steps: 5 })
        await page.mouse.up()
      },
    }
    for (const [name, leave] of Object.entries(waysOut)) {
      await openSaveSheet(page)
      const before = await authState(page)
      await startSignIn(page, button)
      await cancelSignIn(page, before)
      if (name === 'Not now') {
        // Opened and closed again: ready again.
        await startSignIn(page, button)
        await cancelSignIn(page, before)
      }
      await leave()
      await saveSheet(page).waitFor({ state: 'detached', timeout: 2000 })
    }
    // The email step: what is typed stays, and its button works.
    await openSaveSheet(page)
    await tap(page, 'Continue with email')
    await page.locator('[name="displayName"]').fill('Sam Vale')
    await page.locator('[name="email"]').fill('second@example.com')
    const before = await authState(page)
    await startSignIn(page, button)
    await cancelSignIn(page, before)
    await tap(page, 'Not now')
    await tap(page, 'Discard')
    await page.locator('.tabs-dock button').first().click()
    assert.deepEqual([await shownCellar(page), await savedUser(page), exchanged], [cellar, USER_ID, []])
  }))))
}
