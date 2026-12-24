import assert from 'node:assert/strict'
import { closeBrowser } from '../index.mjs'
import { GOOGLE, authState, cancelSignIn, fillEmail, later, startSignIn, submit, withApp } from '../check-helpers.mjs'

export const name = 'closing an ordinary page in the browser changes nothing, even while an email sign-in is running (#458)'

export const check = async () => {
  await withApp({ account: 'signed-out', emailAccount: 'pro', phone: 'ios' }, async (page) => {
    const before = await authState(page)
    await page.getByText('Privacy policy').click()
    await page.waitForFunction(() => window.harnessPhone.opened.length === 1)
    await closeBrowser(page)
    await later(1500)
    assert.deepEqual(await authState(page), before)
    // A cancelled sign-in leaves nothing behind for a later close to cancel.
    await startSignIn(page, GOOGLE)
    await cancelSignIn(page, before)
    await page.route(/grant_type=password/, (route) => later(3000).then(() => route.fallback()))
    await fillEmail(page)
    await submit(page)
    await closeBrowser(page)
    await later(1500)
    assert.equal(await page.locator('.auth-submit').innerText(), 'Please wait…')
    assert.ok(await page.locator('.auth-submit').isDisabled())
    await page.locator('.tabs-dock').waitFor({ timeout: 8000 })
  })
}
