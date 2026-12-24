import assert from 'node:assert/strict'
import { SAVING, WAYS_IN, expectNotice, tap, withApp } from '../check-helpers.mjs'

export const name = 'the save sheet: its own message, cleared by itself (#428)'

export const check = async () => {
  await withApp({ account: 'guest' }, async (page) => {
    await tap(page, 'Save account')
    await page.context().setOffline(true)
    for (const button of WAYS_IN.slice(0, 2)) await expectNotice(page, button, SAVING)
    await page.context().setOffline(false)
    await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
    assert.ok(await page.getByRole('heading', { name: 'Save your account' }).isVisible())
  })
}
