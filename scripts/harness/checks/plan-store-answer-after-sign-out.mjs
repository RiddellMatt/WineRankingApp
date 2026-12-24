import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { isFree, later, missedMember, savedPlan, savedUser, signIn, signInFirstPersonAgain, signOut, switchToSecondPerson } from '../check-helpers.mjs'

export const name = 'plan: a store answer that comes after signing out, or for the account before, gives nobody Pro (#525, criteria 6 and 8)'

export const check = async () => {
  // Who is in when it comes: nobody, someone else, or the same person signed in again.
  await Promise.all(['nobody', 'other', 'same'].map((who) => missedMember(who === 'same' ? { emailAccount: undefined } : {}, async (page, store) => {
    await page.reload()
    await store.asked(1)
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    if (who !== 'nobody') {
      await signIn(page)
      await store.asked(2)
      // The same person: the store can't be asked this time, so only the sign-out puts the older answer out of date.
      store.answer(2, who === 'same' ? 'unknown' : 'inactive')
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      assert.equal(await savedUser(page), who === 'other' ? SECOND_USER_ID : USER_ID)
    }
    await later(1000)
    const before = await savedPlan(page)
    store.answer(1, 'unconfirmed')
    await later(1500)
    assert.deepEqual(await savedPlan(page), before, who)
    if (who === 'nobody') return
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    assert.deepEqual(before, { flag: null, plan: null }, who)
  })))
  // The server confirms A's subscription after A has gone, which only the screen's own account check turns away.
  for (const who of ['nobody', 'other']) {
    await missedMember({}, async (page, store) => {
      await page.reload()
      await store.asked(1)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      if (who === 'other') {
        await signIn(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      }
      await later(1000)
      const before = await savedPlan(page)
      store.answer(1, 'confirmed')
      await later(1500)
      assert.deepEqual(await savedPlan(page), before, `confirmed late, ${who}`)
      if (who === 'other') await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    })
  }
  // Straight from A to B, no sign-out between: A's late answer isn't kept for when A is back.
  await missedMember({}, async (page, store) => {
    await page.reload()
    await store.asked(1)
    await switchToSecondPerson(page)
    await store.asked(2)
    store.answer(2, 'inactive')
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    store.answer(1, 'unconfirmed')
    await later(1000)
    assert.equal(await savedUser(page), SECOND_USER_ID)
    await signInFirstPersonAgain(page)
    await store.asked(3)
    store.answer(3, 'unknown')
    await later(1500)
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, 'back to A')
  })
  // A stays Pro on the store's word, signs out, and B gets their own answer.
  await missedMember({}, async (page, store) => {
    await page.reload()
    await store.asked(1)
    store.answer(1, 'unconfirmed')
    await later(1000)
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    await signIn(page)
    await store.asked(2)
    store.answer(2, 'unknown')
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    await later(1000)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
  })
}
