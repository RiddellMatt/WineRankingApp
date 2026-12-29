import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { CELLAR_FULL, broughtNames, guestOffer, heldNames, later, offerButton, offerGone, offerWords, offeredAgain, proSheetOf, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: a recorded wine is kept beside its twin, a picked one is not doubled, Pro takes all, and a phone that can\'t hold them offers them again (#897)'

const held = async (page) => (await heldNames(page, SECOND_USER_ID)).sort()
const THREE = ['A', 'B', 'C']

export const check = async () => {
  // 11. Recorded by the guest: in twice. Picked from a file and there already: not again, and it takes no room. Another vintage: kept.
  await withGuestOffer({
    cellar: 17, guest: ['Twin'],
    prepare: async (account, page) => {
      account.add(1, { name: 'Twin', winery: 'Guest' })
      account.add(2, { name: 'Picked', winery: 'Guest' })
      const base = { winery: 'Guest', type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 7, ratingEnjoyment: 7, notes: '', purchasedAt: '', taste: {}, photos: [], status: 'tried', fromFile: true }
      await page.evaluate(([key, wines]) => localStorage.setItem(key, JSON.stringify(wines)), [`decanti.held-back-wines.v1.${USER_ID}`, [
        { ...base, id: crypto.randomUUID(), name: 'Picked', vintage: 2019, addedAt: 1 },
        { ...base, id: crypto.randomUUID(), name: 'Picked', vintage: 2012, addedAt: 2 },
      ]])
    },
  }, async (page, account, everyWine) => {
    assert.match(await offerWords(page), /^You have 2 wines .* room for 1, so we'll bring that one now\. The other one stays/)
    await offerButton(page, 'Bring 1').click()
    await offerGone(page)
    assert.deepEqual([account.rows('Picked').map((row) => row.vintage).sort(), account.rows('Twin').length, await held(page)], [[2012, 2019], 1, ['Twin']])
    await everyWine(['Picked', 'Twin'])
  })

  // 12. A Pro account gets them all, matched with nothing.
  await withGuestOffer({ cellar: 23, wishlist: 5, guest: ['A', 'B'], prepare: (account) => (account.add(1, { name: 'A', winery: 'Guest' }), account.pro()) }, async (page, account, everyWine) => {
    await offerButton(page, 'Add 2 wines').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [['A', 'A', 'B'], []])
    await everyWine(['A', 'B'])
  })
  // The screen says Pro and the server doesn't have the purchase yet: what fits goes in, the rest waits for it.
  await withGuestOffer({ cellar: 18, guest: THREE, prepare: (account) => account.pro() }, async (page, account, everyWine) => {
    account.before = ({ method, body }) => (method === 'POST' && account.total() + [body].flat().length > 20 ? CELLAR_FULL : undefined)
    await offerButton(page, 'Add 3 wines').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [['A', 'B'], ['C']])
    await everyWine(THREE)
  })

  // 13. The phone can't keep the held list: the guest's copy stays, and is offered again.
  const fillStorage = (page) => page.evaluate((key) => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new Error('QuotaExceededError')
      return set.call(this, name, value)
    }
  }, `decanti.held-back-wines.v1.${SECOND_USER_ID}`)
  // The account has wines this phone hasn't shown, so "Go Pro" loads the cellar again: the offer stays behind the Pro sheet.
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    const had = account.all().map((row) => row.name)
    for (const n of [1, 2]) account.add(n, { name: `Elsewhere ${n}` })
    await fillStorage(page)
    let loads = 0
    account.answered = (request, answer) => (request.method === 'GET' && !String(request.url).includes('winery') && loads++, answer)
    await offerButton(page, 'Go Pro, bring all').click()
    await proSheetOf(page).waitFor()
    for (const until = Date.now() + 15_000; loads === 0 && Date.now() < until; ) await later(100)
    assert.ok(loads > 0, 'the cellar was loaded again')
    await later(1500)
    assert.equal(await guestOffer(page).count(), 0, 'nothing covers the Pro sheet')
    account.answered = undefined
    await proSheetOf(page).getByRole('button', { name: 'Close' }).click()
    await guestOffer(page).waitFor()
    assert.deepEqual([await held(page), broughtNames(account)], [[], []])
    assert.equal(await offeredAgain(page), true)
    await offerButton(page, 'Keep for later').click()
    await offerGone(page)
    await everyWine(THREE, [...had, 'Elsewhere 1', 'Elsewhere 2'])
  })
  for (const button of ['Keep for later', 'Not now', 'Go Pro, bring all']) {
    await withGuestOffer({ cellar: button === 'Not now' ? 18 : 20, guest: THREE }, async (page, account, everyWine) => {
      await fillStorage(page)
      await offerButton(page, button).click()
      if (button === 'Go Pro, bring all') {
        await proSheetOf(page).waitFor()
        await proSheetOf(page).getByRole('button', { name: 'Close' }).click()
        await guestOffer(page).waitFor()
        await offerButton(page, 'Keep for later').click()
      }
      await offerGone(page)
      assert.deepEqual([await held(page), broughtNames(account)], [[], []], button)
      // The relaunch has room again.
      assert.equal(await offeredAgain(page), true, button)
      await offerButton(page, button === 'Not now' ? 'Not now' : 'Keep for later').click()
      await offerGone(page)
      assert.deepEqual(await held(page), THREE, button)
      await everyWine(THREE)
    })
  }
}
