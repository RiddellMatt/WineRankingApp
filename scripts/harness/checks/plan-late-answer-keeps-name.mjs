import assert from 'node:assert/strict'
import { DOWN, assertConfirmed, clockStarted, goOnline, holdReads, later, openEditProfile, planServer, withApp } from '../check-helpers.mjs'

export const name = 'plan: a late answer keeps a name saved while it was out (#475)'

export const check = async () => {
  const server = planServer('pro')
  const held = holdReads(server)
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    held.at(1)
    await page.reload()
    await held.asked
    // The load that replaces it gets nowhere; the profile comes another way and is edited.
    server.down = DOWN
    await goOnline(page)
    await clockStarted(page)
    server.down = undefined
    const input = await openEditProfile(page)
    // A photo save brings the profile; until then there is no name to edit (#564).
    await page.context().route('**/storage/v1/object/public/**', (route) => route.fulfill({ status: 204 }))
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
    await page.locator('.account-panel input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
    await page.getByText('Profile photo updated.').waitFor()
    await input.fill('Harper New')
    await page.locator('.account-profile-form button[type="submit"]').click()
    await page.getByText('Display name saved.').waitFor()
    await held.release()
    await later(1000)
    await assertConfirmed(page)
    await page.locator('.tabs-dock button').first().click()
    assert.equal(await (await openEditProfile(page)).inputValue(), 'Harper New')
  })
}
