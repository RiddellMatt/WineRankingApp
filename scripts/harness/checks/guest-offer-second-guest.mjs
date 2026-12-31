import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { GOOGLE, REFUSED, broughtNames, heldNames, nextGuest, offerButton, offerGone, offerWords, offeredAgain, proSheetOf, signOut, startSignIn, guestOffer, tab, withGuestOffer } from '../check-helpers.mjs'
import { finishSignIn } from '../index.mjs'
import { WINE_STORAGE_KEY } from '../../../src/brand.ts'

export const name = 'guest offer: whatever is answered to a second guest\'s offer, the wines put off earlier in the same run are offered at the next launch (#946)'

const FIRST = ['Mine 1', 'Mine 2']
const ASKED = "Your wines weren't added. We'll ask again next time you open Decanti."
const held = async (page) => (await heldNames(page, SECOND_USER_ID)).sort()
const names = (account, wines) => account.all().map((row) => row.name).filter((each) => wines.includes(each)).sort()

/** "Add" is refused, then "Not now". */
async function putOff(page, account) {
  account.before = ({ method }) => (method === 'POST' ? REFUSED : undefined)
  await offerButton(page, 'Add 2 wines').click()
  await page.locator('.toast').filter({ hasText: "Couldn't upload your wines" }).first().waitFor({ timeout: 10_000 })
  account.before = undefined
  await offerButton(page, 'Not now').click()
  await offerGone(page)
  await page.locator('.toast').filter({ hasText: ASKED }).waitFor()
  assert.equal(await page.locator('.toast').filter({ hasText: 'try again' }).count(), 0)
}

export const check = async () => {
  const lost = []
  for (const { answer, wines, cellar = 3, adds = [], holds = [] } of [
    { answer: 'Not now', wines: ['New 1'] },
    { answer: 'Add 1 wine', wines: ['New 1'], adds: ['New 1'] },
    { answer: 'Keep for later', wines: ['New 1'], cellar: 20, holds: ['New 1'] },
    { answer: 'Go Pro, bring all', wines: ['New 1'], cellar: 20, holds: ['New 1'] },
    { answer: 'Bring 1', wines: ['New 1', 'New 2'], cellar: 19, adds: ['New 1'], holds: ['New 2'] },
  ]) {
    await withGuestOffer({ cellar: 3, guest: FIRST }, async (page, account) => {
      await putOff(page, account)
      for (let n = 3; n < cellar; n++) account.add(n)
      await nextGuest(page, wines)
      assert.match(await offerWords(page), new RegExp(`^You have ${wines.length} wine`), `${answer}: only theirs`)
      await offerButton(page, answer).click()
      await offerGone(page)
      if (answer.startsWith('Go Pro')) await proSheetOf(page).waitFor()
      assert.deepEqual([names(account, wines), await held(page), broughtNames(account)], [adds, holds, []], answer)
      if (!(await offeredAgain(page))) return void lost.push(answer)
      assert.match(await offerWords(page), /^Your wines weren't added last time\. You have 2 wines /, answer)
      if (cellar > 3) return
      await offerButton(page, 'Add 2 wines').click()
      await offerGone(page)
      assert.deepEqual([broughtNames(account), await offeredAgain(page)], [FIRST, false], answer)
    })
  }
  // Closed with a tab tap instead, both guests' wines are on one sheet next time. Closing that one is final for the new one.
  await withGuestOffer({ cellar: 3, guest: FIRST }, async (page, account) => {
    await putOff(page, account)
    await nextGuest(page, ['New 1'])
    assert.ok(!(await offerWords(page)).includes("won't ask again"), 'a first offer reads as it did')
    await tab(page, 'Cellar')
    await offerGone(page)
    assert.equal(await offeredAgain(page), true)
    assert.match(await offerWords(page), /^You have 3 wines .* If you close this without adding them, we won't ask again\.$/)
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    assert.equal(await offeredAgain(page), false)
  })
  // The offer of this device's own wines, to the same account while it is empty.
  for (const answer of ['Not now', 'Add 1 wine']) {
    await withGuestOffer({ cellar: 0, guest: FIRST }, async (page, account) => {
      await putOff(page, account)
      await signOut(page)
      await page.getByRole('button', { name: GOOGLE, exact: true }).waitFor()
      await page.evaluate((key) => localStorage.setItem(key, JSON.stringify([{ id: '55555555-5555-4555-8555-555555555555', name: 'On this device', winery: 'Own', vintage: 2018, type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 7, ratingEnjoyment: 7, notes: '', purchasedAt: '', taste: {}, photos: [], status: 'tried', addedAt: 1 }])), WINE_STORAGE_KEY)
      await startSignIn(page, GOOGLE)
      await finishSignIn(page)
      await guestOffer(page).waitFor({ timeout: 15_000 })
      assert.match(await offerWords(page), /^You have 1 wine /)
      await offerButton(page, answer).click()
      await offerGone(page)
      assert.deepEqual(names(account, ['On this device']), answer === 'Not now' ? [] : ['On this device'])
      await page.reload()
      if (!(await guestOffer(page).waitFor({ timeout: 8000 }).then(() => true, () => false))) return void lost.push(`device: ${answer}`)
      assert.match(await offerWords(page), /^Your wines weren't added last time\. You have 2 wines /)
    })
  }
  assert.deepEqual(lost, [], 'the first guest\'s wines are gone')
}
