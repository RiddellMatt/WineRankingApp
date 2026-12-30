import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { broughtNames, guestOffer, heldNames, later, offerButton, offerGone, offerWords, offeredAgain, openEditProfile, savedUser, tab, withGuestOffer } from '../check-helpers.mjs'

export const name = 'a guest who deletes their account, then signs in to another: their wines are no longer offered once it is deleted, and those already accepted stay (#768)'

const COPY = 'decanti.guest-carry-over.v1'
const OTHER_GUEST = '33333333-3333-4333-8333-333333333333'
const MINE = ['Mine 1', 'Mine 2']

/** The guest's deletion waits for `land()`, and they sign in to a free account meanwhile. `other`: another guest's wine waits on the phone too. */
async function offeredWhileDeleting({ other = false, ...options }, run) {
  const answer = Promise.withResolvers()
  let asked = 0
  const first = async (page) => {
    await page.context().route('**/functions/v1/delete-account', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback()
      asked++
      await answer.promise
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: true } })
    })
    if (other) {
      await page.evaluate(([key, fromUserId]) => localStorage.setItem(key, JSON.stringify([{ fromUserId, wines: [{ id: 'theirs', name: 'Theirs', winery: 'Guest', vintage: 2018, type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 7, ratingEnjoyment: 7, notes: '', purchasedAt: '', taste: {}, photos: [], status: 'tried', addedAt: 1 }] }])), [COPY, OTHER_GUEST])
    }
    await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await page.locator('.account-delete-form').getByRole('button', { name: 'Delete account' }).click()
    for (let i = 0; i < 50 && !asked; i++) await later(100)
    assert.equal(asked, 1)
    await tab(page, 'Cellar')
  }
  await withGuestOffer({ cellar: 3, guest: MINE, first, ...options }, async (page, account) => {
    const land = async () => {
      const heard = page.waitForResponse((response) => response.url().endsWith('/delete-account'))
      answer.resolve()
      await heard
    }
    await run(page, account, land)
    assert.equal(await savedUser(page), SECOND_USER_ID, 'still signed in')
  })
}
const held = (page) => heldNames(page, SECOND_USER_ID)

export const check = async () => {
  // Open when it succeeds: closed, nothing brought, and not offered after a reload.
  await offeredWhileDeleting({}, async (page, account, land) => {
    await land()
    await offerGone(page)
    await later(500)
    assert.equal(await page.locator('.toast').count(), 0, 'and nothing is said')
    assert.deepEqual([broughtNames(account), await held(page), await offeredAgain(page)], [[], [], false])
  })
  // Another guest's wine in the same offer stays in it.
  await offeredWhileDeleting({ other: true }, async (page, account, land) => {
    assert.match(await offerWords(page), /You have 3 wines/)
    await land()
    await guestOffer(page).getByText('You have 1 wine on this device').waitFor()
    assert.equal(await offeredAgain(page), true)
    await offerButton(page, 'Add 1 wine').click()
    await offerGone(page)
    assert.deepEqual(broughtNames(account), ['Theirs'])
  })
  // Accepted before the answer: theirs.
  await offeredWhileDeleting({}, async (page, account, land) => {
    await offerButton(page, 'Add 2 wines').click()
    await offerGone(page)
    await land()
    assert.equal(await offeredAgain(page), false)
    assert.deepEqual(broughtNames(account), MINE)
  })
  // Accepted, and still on their way: a failed upload can be tried again.
  await offeredWhileDeleting({}, async (page, account, land) => {
    const sent = Promise.withResolvers()
    const go = Promise.withResolvers()
    account.before = async ({ method }) => {
      if (method !== 'POST') return undefined
      sent.resolve()
      await go.promise
      return { status: 400, body: { code: 'X', message: 'no' } }
    }
    await offerButton(page, 'Add 2 wines').click()
    await sent.promise
    await land()
    await later(500)
    assert.equal(await guestOffer(page).count(), 1, 'the sheet stays while they are sent')
    go.resolve()
    await offerButton(page, 'Add 2 wines').waitFor()
    account.before = undefined
    await page.locator('.toast').filter({ hasText: "Couldn't upload your wines" }).waitFor()
    await offerButton(page, 'Add 2 wines').click()
    await offerGone(page)
    assert.deepEqual(broughtNames(account), MINE)
  })
  // With motion on: "Keep for later" counts, though the sheet is still sliding away when the answer comes.
  await offeredWhileDeleting({ cellar: 20 }, async (page, account, land) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    // The slide is held open until the answer has been heard.
    await page.evaluate(() => {
      const { setTimeout: set, clearTimeout: clear } = window
      let slide
      window.setTimeout = (run, ms, ...args) => {
        if (ms !== 250) return set(run, ms, ...args)
        window.endSlide = run
        return (slide = set(() => {}, 2 ** 31 - 1))
      }
      // A sheet that is taken away doesn't finish its slide.
      window.clearTimeout = (id) => (id === slide && (window.endSlide = () => {}), clear(id))
    })
    await offerButton(page, 'Keep for later').click()
    await page.locator('.is-closing .upload-local-sheet').waitFor({ state: 'attached' })
    await land()
    await page.waitForFunction((key) => localStorage.getItem(key) === null, COPY)
    await page.evaluate(() => window.endSlide())
    await offerGone(page)
    assert.deepEqual([(await held(page)).sort(), broughtNames(account)], [MINE, []])
  })
}
