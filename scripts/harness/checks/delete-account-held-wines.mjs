import assert from 'node:assert/strict'
import { closePro, goProFromImport, heldNames, importSheet, later, openEditProfile, pickImport, withImport } from '../check-helpers.mjs'
import { SECOND_USER_ID } from '../backend.mjs'

export const name = 'deleting the account removes its wines that wait for Pro from the phone (#877)'

const DELETED = { 'POST /functions/v1/delete-account': () => ({ status: 200, body: { ok: true } }) }

export const check = async () => {
  for (const account of ['free', 'guest']) {
    await withImport({ server: { account, cellar: 3 }, routes: DELETED }, async (page) => {
      await pickImport(page)
      await goProFromImport(page, 'Go Pro, import all')
      await closePro(page)
      await page.locator('.rank-reveal-backdrop').click({ position: { x: 100, y: 5 } })
      await importSheet(page).waitFor({ state: 'detached' })
      assert.equal((await heldNames(page)).length, 30)
      // Someone else's, who signed out here.
      await page.evaluate((id) => localStorage.setItem(`decanti.held-back-wines.v1.${id}`, '[{"id":"x","name":"Theirs"}]'), SECOND_USER_ID)
      await openEditProfile(page)
      await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
      await page.getByLabel('Type DELETE to confirm').fill('DELETE')
      await page.locator('.account-delete-form').getByRole('button', { name: 'Delete account' }).click()
      await page.getByRole('button', { name: /^Try/ }).first().waitFor()
      await later(500)
      const left = await page.evaluate(() => Object.entries(localStorage).filter(([, value]) => value.includes('Import Wine')).map(([key]) => key))
      assert.deepEqual([await heldNames(page), left, await heldNames(page, SECOND_USER_ID)], [[], [], ['Theirs']], account)
      assert.doesNotMatch(await page.locator('body').innerText(), /still on this phone/, account)
      await page.reload()
      await page.getByRole('button', { name: /^Try/ }).first().click()
      await page.locator('.tabs-dock').waitFor()
      await later(1500)
      assert.equal(await page.locator('#upload-local-title').count(), 0, `${account}: nothing is offered to the next account`)
    })
  }
}
