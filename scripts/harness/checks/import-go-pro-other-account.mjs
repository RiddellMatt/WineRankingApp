import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { bothServers, buyPro, fillEmail, goProFromImport, heldNames, importServer, importSheet, importTitle, later, pickImport, signOut, submit, withApp } from '../check-helpers.mjs'

export const name = "import: one account's wines still on their way when someone else signs in never hold up, use up or drop the next one's (#877)"

export const check = async () => {
  // The first upload gets no answer while the other person buys, or it gets in while their wines wait on a phone with no room.
  for (const meanwhile of ['stuck', 'arrives']) {
    const first = importServer({ cellar: 15 })
    const next = importServer({ cellar: 15, userId: SECOND_USER_ID })
    let buyer = first
    const stuck = Promise.withResolvers()
    const sent = Promise.withResolvers()
    first.before = async (request) => {
      if (request.method !== 'POST') return undefined
      sent.resolve()
      await stuck.promise
      return undefined
    }
    await withApp({ emailAccount: 'free', store: true, phone: 'ios', routes: bothServers(first, next) }, async (page) => {
      await page.exposeFunction('harnessStoreLink', () => buyer.pro())
      await pickImport(page)
      await goProFromImport(page)
      await buyPro(page)
      await importTitle(page, 'Importing…')
      await sent.promise
      await page.locator('.rank-reveal-backdrop').click({ position: { x: 100, y: 5 } })
      await importSheet(page).waitFor({ state: 'detached' })
      await signOut(page)
      const sure = page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' })
      await sure.or(page.locator('.auth-choices')).first().waitFor()
      if (await sure.count()) await sure.click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      buyer = next
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      if (meanwhile === 'arrives') await page.evaluate((key) => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function (name, value) {
          if (name === key) throw new Error('QuotaExceededError')
          return set.call(this, name, value)
        }
      }, `decanti.held-back-wines.v1.${SECOND_USER_ID}`)
      await pickImport(page)
      await goProFromImport(page)
      if (meanwhile === 'arrives') {
        stuck.resolve()
        await later(1000)
        assert.deepEqual([first.imported(), await heldNames(page, USER_ID)], [[30, 30], []])
      }
      await buyPro(page)
      await importTitle(page, 'Added 30 wines')
      assert.deepEqual([next.imported(), await heldNames(page, SECOND_USER_ID)], [[30, 30], []], meanwhile)
      if (meanwhile === 'stuck') {
        assert.deepEqual([first.imported(), (await heldNames(page, USER_ID)).length], [[0, 0], 30], 'the first ones are still held')
        stuck.resolve()
        await later(1000)
        assert.deepEqual([next.imported(), next.total()], [[30, 30], 45])
      }
      assert.deepEqual([first.faults, next.faults], [[], []])
    })
  }
}
