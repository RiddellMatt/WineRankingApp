import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, CELLAR_FULL, NEEDS_CONNECTION, broughtNames, guestOffer, heldNames, later, offerButton, offerGone, offerWords, offeredAgain, proSheetOf, tab, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: a count that changed, a refusal, a lost answer or a dead connection never loses a wine or adds it twice (#897)'

const held = async (page) => (await heldNames(page, SECOND_USER_ID)).sort()
const THREE = ['A', 'B', 'C']
const toast = (page, words) => page.locator('.toast').filter({ hasText: words }).first().waitFor({ timeout: 10_000 })
const FAILED = "Couldn't upload your wines."
const isSave = ({ method }) => method === 'POST'
/** The count at the tap, not the load of the cellar. */
const isCount = ({ method, url }) => method === 'GET' && String(url).includes('winery')
const isLoad = ({ method, url }) => method === 'GET' && !String(url).includes('winery')
const nothingMoved = async (page, account, where) => {
  assert.deepEqual([broughtNames(account), await held(page), await guestOffer(page).count()], [[], [], 1], where)
}

export const check = async () => {
  // 6. Another phone filled the cellar, or made room, after the sheet was drawn.
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    const had = account.all().map((row) => row.name)
    account.add(1, { name: 'Elsewhere 1' })
    account.add(2, { name: 'Elsewhere 2' })
    await offerButton(page, 'Bring 2').click()
    await toast(page, 'Your free account is full now. The 3 wines stay on this device and go in as soon as you go Pro.')
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page), account.total()], [[], THREE, 20])
    await everyWine(THREE, [...had, 'Elsewhere 1', 'Elsewhere 2'])
  })
  await withGuestOffer({ cellar: 18, guest: ['A', 'B', 'C', 'D'] }, async (page, account, everyWine) => {
    const [gone] = account.rows('')
    const had = account.all().map((row) => row.name).filter((title) => title !== gone.name)
    account.remove(gone.name)
    await offerButton(page, 'Bring 2').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page), account.total()], [THREE, ['D'], 20])
    assert.equal(await page.locator('.toast').filter({ hasText: 'stay' }).count(), 0)
    await everyWine(['A', 'B', 'C', 'D'], had)
  })
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    const had = account.all().map((row) => row.name)
    for (const n of [1, 2]) account.add(n, { name: `Elsewhere ${n}` })
    await offerButton(page, 'Go Pro, bring all').click()
    await proSheetOf(page).waitFor()
    assert.deepEqual([broughtNames(account), await held(page)], [[], THREE])
    assert.equal(await page.locator('.toast').filter({ hasText: 'stay' }).count(), 0, "nothing covers the Pro sheet's button")
    await everyWine(THREE, [...had, 'Elsewhere 1', 'Elsewhere 2'])
  })

  await withGuestOffer({ cellar: 19, guest: ['A'] }, async (page, account, everyWine) => {
    const had = account.all().map((row) => row.name)
    account.add(1, { name: 'Elsewhere' })
    await offerButton(page, 'Add 1 wine').click()
    await toast(page, 'Your free account is full now. The wine stays on this device and goes in as soon as you go Pro.')
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [[], ['A']])
    await everyWine(['A'], [...had, 'Elsewhere'])
  })

  // 7. The count changes between the read and the save: once, and every time.
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    const had = account.all().map((row) => row.name)
    let saves = 0
    account.before = (request) => {
      if (isSave(request) && ++saves === 1) account.add(1, { name: 'Elsewhere' })
    }
    await offerButton(page, 'Bring 2').click()
    await toast(page, 'The other 2 stay on this device and go in as soon as you go Pro.')
    assert.deepEqual([saves, broughtNames(account), await held(page), account.total()], [2, ['A'], ['B', 'C'], 20])
    await everyWine(THREE, [...had, 'Elsewhere'])
  })
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    let saves = 0
    account.before = (request) => (isSave(request) ? (saves++, CELLAR_FULL) : undefined)
    await offerButton(page, 'Bring 2').click()
    await toast(page, FAILED)
    assert.equal(saves, 2, 'tried again once')
    await nothingMoved(page, account, 'refused twice')
    // 8. Some don't fit: "Not now" adds nothing and holds them all.
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [[], THREE])
    assert.equal(await offeredAgain(page), false)
    await everyWine(THREE)
  })

  // 8. Everything fits. A failed try: back on the next launch. No failed try: gone, as before.
  await withGuestOffer({ cellar: 5, guest: THREE }, async (page, account, everyWine) => {
    assert.equal(await offerWords(page), "You have 3 wines on this device. Add them to your account so they're backed up and on every device you sign in to.")
    account.before = (request) => (isSave(request) ? BUSY : undefined)
    await offerButton(page, 'Add 3 wines').click()
    await toast(page, FAILED)
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [[], []])
    account.before = undefined
    assert.equal(await offeredAgain(page), true)
    await offerButton(page, 'Add 3 wines').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [THREE, []])
    await everyWine(THREE)
  })
  await withGuestOffer({ cellar: 5, guest: THREE }, async (page, account) => {
    await offerButton(page, 'Not now').click()
    await offerGone(page)
    assert.deepEqual([await offeredAgain(page), broughtNames(account), await held(page)], [false, [], []])
  })
  // A tab tap isn't an answer.
  await withGuestOffer({ cellar: 20, guest: THREE }, async (page, account, everyWine) => {
    await tab(page, 'Stats')
    await offerGone(page)
    assert.deepEqual([await held(page), await offeredAgain(page)], [[], true])
    await offerButton(page, 'Keep for later').click()
    await offerGone(page)
    await everyWine(THREE)
  })
  // With motion on: a tab tap while the sheet slides away after "Keep for later" doesn't undo that answer.
  await withGuestOffer({ cellar: 20, guest: THREE }, async (page, account, everyWine) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => {
      const press = (selector, words) => [...document.querySelectorAll(selector)].find((button) => button.innerText.includes(words)).click()
      press('.rank-reveal-actions button', 'Keep for later')
      setTimeout(press, 60, '.tabs-dock button', 'Stats')
    })
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [[], THREE])
    assert.equal(await offeredAgain(page), false)
    await everyWine(THREE)
  })

  // 9. The cellar doesn't load: no offer, until it does.
  let asked = 0
  await withGuestOffer({ cellar: 18, guest: THREE, offered: false, prepare: (account) => (account.before = (request) => (isLoad(request) ? (asked++, BUSY) : undefined)) }, async (page, account, everyWine) => {
    // The new account is open once the sign-in screen has gone and its cellar is asked for: a tab tap before that is lost.
    await page.locator('.auth-screen').waitFor({ state: 'detached', timeout: 15_000 })
    for (const until = Date.now() + 15_000; asked === 0 && Date.now() < until; ) await later(100)
    assert.ok(asked > 0, "the account's cellar was asked for")
    await tab(page, 'Cellar')
    await page.locator('.cellar-load-error').waitFor({ timeout: 30_000 })
    await later(1000)
    assert.equal(await guestOffer(page).count(), 0)
    account.before = undefined
    await page.getByRole('button', { name: 'Try again' }).first().click()
    await guestOffer(page).waitFor({ timeout: 15_000 })
    await offerButton(page, 'Bring 2').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page)], [['A', 'B'], ['C']])
    await everyWine(THREE)
  })

  // 10. Offline at the tap; the count can't be read; and the save got through but its answer was lost.
  await withGuestOffer({ cellar: 18, guest: THREE }, async (page, account, everyWine) => {
    await page.context().setOffline(true)
    for (const button of ['Bring 2', 'Go Pro, bring all']) {
      await offerButton(page, button).click()
      await toast(page, NEEDS_CONNECTION)
      await nothingMoved(page, account, `offline: ${button}`)
      assert.equal(await proSheetOf(page).count(), 0)
    }
    await page.context().setOffline(false)
    account.before = (request) => (isCount(request) ? BUSY : undefined)
    await later(1000)
    await offerButton(page, 'Bring 2').click()
    await toast(page, FAILED)
    await nothingMoved(page, account, 'no count')
    account.before = undefined
    account.answered = (request, answer) => (isSave(request) ? null : answer)
    const batches = account.batches
    await offerButton(page, 'Bring 2').click()
    while (account.batches === batches) await later(50)
    await offerButton(page, 'Bring 2').and(page.locator(':enabled')).waitFor({ timeout: 20_000 })
    assert.deepEqual([broughtNames(account), await held(page), await guestOffer(page).count()], [['A', 'B'], [], 1], 'answer lost')
    account.answered = undefined
    const [first] = account.rows('A')
    account.edit(first.id, { notes: 'Changed since' })
    await offerButton(page, 'Bring 2').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account), await held(page), account.total(), account.rows('A')[0].notes], [['A', 'B'], ['C'], 20, 'Changed since'])
    // This phone shows them too.
    await tab(page, 'Cellar')
    await page.locator('.cellar-segment-btn').filter({ hasText: '20' }).waitFor({ timeout: 10_000 })
    await everyWine(THREE)
  })
}
