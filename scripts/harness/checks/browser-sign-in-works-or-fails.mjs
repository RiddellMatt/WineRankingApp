import assert from 'node:assert/strict'
import { closeBrowser, finishSignIn } from '../index.mjs'
import { GOOGLE, assertSaved, countExchanges, later, openSaveSheet, shownCellar, startSignIn, watchSignIn, withApp } from '../check-helpers.mjs'

export const name = 'a sign-in that works never shows the sheet ready on the way, and one that fails acts as before (#458)'

export const check = async () => {
  const ways = {
    'redirect, then the browser closes': async (page) => { await finishSignIn(page); await closeBrowser(page) },
    'the browser closes, then the redirect': async (page) => { await closeBrowser(page); await later(400); await finishSignIn(page) },
    'a slow exchange': async (page) => { await finishSignIn(page); await closeBrowser(page) },
  }
  await Promise.all(Object.entries(ways).map(([name, finish]) => withApp({ account: 'guest', phone: 'ios' }, async (page) => {
    const cellar = await shownCellar(page)
    const exchanged = countExchanges(page)
    if (name === 'a slow exchange') await page.route(/grant_type=pkce/, (route) => later(3000).then(() => route.fallback()))
    await openSaveSheet(page)
    await startSignIn(page, GOOGLE)
    await watchSignIn(page)
    await finish(page)
    await assertSaved(page, cellar, name)
    assert.deepEqual([exchanged.length, await page.evaluate(() => window.readySeen)], [1, 0], name)
  })))
  await withApp({ account: 'signed-out', phone: 'ios' }, async (page) => {
    await startSignIn(page, GOOGLE)
    await finishSignIn(page, { error: 'Something odd' })
    await page.locator('.auth-screen .form-error').waitFor()
    assert.equal(await page.locator('.auth-screen button:disabled').count(), 0)
  })
}
