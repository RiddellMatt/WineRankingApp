import assert from 'node:assert/strict'
import { closeBrowser, openedInBrowser } from '../index.mjs'
import { GOOGLE, OFFLINE, SAVING, authState, cancelSignIn, expectNotice, later, openSaveSheet, skipAhead, startSignIn, withApp } from '../check-helpers.mjs'

export const name = 'connection lost with the browser open: ready once it closes, and the next tap says a connection is needed and opens nothing; cancelling a later try takes that notice away (#458)'

export const check = async () => {
  await Promise.all([['guest', SAVING], ['signed-out', OFFLINE]].flatMap(([account, words]) => [false, true].map((expired) => withApp({ account, phone: 'ios' }, async (page) => {
    if (account === 'guest') await openSaveSheet(page)
    const before = await authState(page)
    await startSignIn(page, GOOGLE)
    // An hour in the browser: the token has run out, so reading the session would wait for the network.
    if (expired) await skipAhead(page, 25 * 3_600_000)
    await page.context().setOffline(true)
    await later(300)
    await closeBrowser(page)
    await page.locator('.auth-screen .oauth.google:enabled').waitFor({ timeout: 2000 })
    assert.deepEqual((await authState(page)).words, before.words)
    const opened = (await openedInBrowser(page)).length
    await expectNotice(page, GOOGLE, words)
    assert.equal((await openedInBrowser(page)).length, opened)
    // Back online, one more try and a cancel: the old notice goes, with the room it held.
    await page.context().setOffline(false)
    await startSignIn(page, GOOGLE)
    await cancelSignIn(page, before)
    assert.equal(await page.locator('.auth-notice > *').count(), 0, 'the old notice is gone')
  }))))
}
