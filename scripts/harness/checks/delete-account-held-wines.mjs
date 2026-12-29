import assert from 'node:assert/strict'
import { closePro, goProFromImport, heldNames, importSheet, later, openEditProfile, pickImport, withImport } from '../check-helpers.mjs'
import { SECOND_USER_ID } from '../backend.mjs'

export const name = 'deleting the account removes its wines that wait for Pro from the phone (#877)'


export const check = async () => {
  // `ends`: the session is over before the answer comes, as when the server ends it first.
  for (const [account, ends] of [['free', false], ['guest', false], ['free', true], ['guest', true]]) {
    const answer = Promise.withResolvers()
    if (!ends) answer.resolve()
    const DELETED = { 'POST /functions/v1/delete-account': () => answer.promise.then(() => ({ status: 200, body: { ok: true } })) }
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
      if (ends) {
        await later(300)
        await page.evaluate(() => {
          const key = Object.keys(localStorage).find((each) => each.endsWith('-auth-token'))
          localStorage.removeItem(key)
          // How supabase-js hears that the session ended somewhere else.
          new BroadcastChannel(key.slice(key.indexOf('sb-'))).postMessage({ event: 'SIGNED_OUT', session: null })
        })
        await page.locator('.auth-choices').waitFor()
        assert.equal((await heldNames(page)).length, 30, 'nothing goes before the answer')
        answer.resolve()
      }
      await page.getByRole('button', { name: /^Try/ }).first().waitFor()
      await later(500)
      const left = await page.evaluate(() => Object.entries(localStorage).filter(([, value]) => value.includes('Import Wine')).map(([key]) => key))
      assert.deepEqual([await heldNames(page), left, await heldNames(page, SECOND_USER_ID)], [[], [], ['Theirs']], account)
      // A welcome screen that opened before the answer keeps its words until the app is opened again.
      if (!ends) assert.doesNotMatch(await page.locator('body').innerText(), /still on this phone/, account)
      await page.reload()
      await page.getByRole('button', { name: /^Try/ }).first().waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(), /still on this phone|Sign in again/, account)
      await page.getByRole('button', { name: /^Try/ }).first().click()
      await page.locator('.tabs-dock').waitFor()
      await later(1500)
      assert.equal(await page.locator('#upload-local-title').count(), 0, `${account}: nothing is offered to the next account`)
    })
  }
}
