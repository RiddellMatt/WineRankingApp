import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { later, openEditProfile, savedUser, signOut, withApp } from '../check-helpers.mjs'

export const name = 'signing out stays signed out when a change made just before is answered afterwards (#1161)'

export const check = async () => {
  let answer
  const { session } = createBackend({ account: 'pro' })
  const held = () => new Promise((resolve) => { answer = () => resolve({ status: 200, body: session().user }) })
  await withApp({ account: 'pro', routes: { 'PUT /auth/v1/user': held } }, async (page) => {
    await openEditProfile(page)
    await page.locator('.settings-switch').first().evaluate((control) => control.click())
    await later(500)
    assert.ok(answer, 'the change is on its way')
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    answer()
    await later(1000)
    assert.equal(await savedUser(page), null, 'nothing saved again')
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.auth-choices').waitFor({ timeout: 10_000 })
    assert.equal(await page.locator('.tabs-dock').count(), 0)
  })
}
