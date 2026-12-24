import assert from 'node:assert/strict'
import { recordData, whatOf, withApp } from '../check-helpers.mjs'

export const name = "nobody saved, or a session that can't be read: the welcome screen, as before (#452 B21)"

export const check = async () => {
  await Promise.all([null, 'not a session', '{"access_token":"a"}'].flatMap((stored) => [false, true].map((offline) => withApp({ account: 'signed-out' }, async (page) => {
    if (stored) await page.evaluate((value) => localStorage.setItem('sb-decanti-harness-auth-token', value), stored)
    if (offline) await page.context().setOffline(true)
    const sent = recordData(page)
    await page.reload()
    await page.locator('.auth-choices').waitFor({ timeout: 10_000 })
    assert.equal(await page.locator('.auth-notice p').count(), 0)
    assert.deepEqual(whatOf(sent), [])
  }))))
}
