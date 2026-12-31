import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { finishSignIn } from '../index.mjs'
import { GOOGLE, bothServers, goProFromImport, heldNames, importServer, later, pickImport, refuseLogin, saveSheet, startSignIn, tap, withApp } from '../check-helpers.mjs'

export const name = 'import: a guest who signs in to an existing free account: at Pro, no wine they recorded or picked is lost, whatever it resembles (#877)'

/** 20 old tastings, which go in first; the first one again without a year; and five more. */
const FILE = {
  name: 'wines.csv', mimeType: 'text/csv',
  buffer: Buffer.from(['Winery,Wine name,Vintage,Region,Country,Wine type,Your rating,Date tasted',
    ...Array.from({ length: 20 }, (_, n) => `House ${n},Import Wine ${n},2019,Napa,United States,Red,4,2015-01-${String(n + 1).padStart(2, '0')}`),
    'House 0,Import Wine 0,,Napa,United States,Red,2,',
    ...[20, 21, 22, 23, 24].map((n) => `House ${n},Import Wine ${n},2019,Napa,United States,Red,4,`)].join('\n')),
}
const HELD = `decanti.held-back-wines.v1.${SECOND_USER_ID}`

export const check = async () => {
  for (const fullPhone of [false, true]) {
    const guest = importServer({ account: 'guest', cellar: 3 })
    // A real free account takes 20: this one is empty, so 20 fit, and the guest's wishlist bottle.
    const account = importServer({ account: 'free', cellar: 0, wishlist: 0, userId: SECOND_USER_ID })
    await withApp({ account: 'guest', emailAccount: 'free', store: true, phone: 'ios', routes: bothServers(guest, account) }, async (page) => {
      const recorded = guest.rows('')
      assert.equal(recorded.length, 3)
      await pickImport(page, FILE)
      await goProFromImport(page)
      await tap(page, 'Save your account to continue')
      await saveSheet(page).waitFor()
      await startSignIn(page, GOOGLE)
      await startSignIn(page, await refuseLogin(page, GOOGLE))
      await finishSignIn(page)
      const offer = page.getByRole('dialog').filter({ has: page.locator('#upload-local-title') })
      await offer.waitFor({ timeout: 15_000 })
      // The copy that is offered leaves no room for the ones that will wait.
      if (fullPhone) await page.evaluate((key) => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function (name, value) {
          if (name === key && localStorage.getItem('decanti.guest-carry-over.v1')) throw new Error('QuotaExceededError')
          return set.call(this, name, value)
        }
      }, HELD)
      await offer.getByRole('button', { name: /^Bring / }).click()
      await offer.waitFor({ state: 'detached' })
      await later(500)
      const waiting = [...recorded.map((row) => row.name), 'Import Wine 0', ...[20, 21, 22, 23, 24].map((n) => `Import Wine ${n}`)].sort()
      assert.deepEqual([account.imported(), (await heldNames(page, SECOND_USER_ID)).sort()], [[20, 20], waiting], `full phone: ${fullPhone}`)

      // On another phone: the same three wines and one of the picked ones are added, and the year is taken off "Import Wine 0".
      for (const { name: title, winery, vintage, region } of recorded) account.add(0, { name: title, winery, vintage, region })
      account.add(21)
      const [first] = account.rows('Import Wine 0')
      account.edit(first.id, { vintage: null })
      assert.deepEqual(account.rows('Import Wine 0').map((row) => row.vintage), [null], 'the edit reached the account')
      account.pro()
      await page.reload()
      await page.locator('.toast').filter({ hasText: 'Added 8 wines to your cellar.' }).waitFor({ timeout: 15_000 })
      for (const row of recorded) {
        const both = account.rows(row.name)
        assert.equal(both.length, 2, row.name)
        assert.ok(both.some((each) => each.notes === row.notes && each.rating_enjoyment === row.rating_enjoyment && each.tried_on === row.tried_on), `${row.name}: as the guest recorded it`)
      }
      assert.deepEqual(account.rows('Import Wine 0').map((row) => row.rating_enjoyment).sort(), [4, 8], 'both rows of the file')
      assert.deepEqual(account.rows('Import Wine 21').map((row) => row.notes), ['Mine'], 'added another way: once')
      assert.deepEqual([account.imported(), account.total(), await heldNames(page, SECOND_USER_ID), account.faults], [[26, 25], 32, [], []])
    })
  }
}
