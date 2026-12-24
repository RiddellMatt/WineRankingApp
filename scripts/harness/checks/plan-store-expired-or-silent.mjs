import assert from 'node:assert/strict'
import { assertNeverFree, favorite, goOnline, isFree, isPro, later, missedMember, savedPlan, watchForFree } from '../check-helpers.mjs'

export const name = "plan: expired, refunded, or a store that can't be asked: free once it answers, with no error, and Pro stays on screen until then (#525, criteria 4, 5 and 9)"

export const check = async () => {
  await Promise.all(['inactive', 'unknown'].map((answer) => missedMember({}, async (page, store) => {
    await watchForFree(page)
    await page.reload()
    await store.asked(1)
    // Meanwhile a save makes the app read the profile, which says free. The store may know better.
    await favorite(page)
    await isPro(page)
    await assertNeverFree(page)
    assert.equal((await savedPlan(page)).flag, 'active', answer)
    assert.deepEqual([await page.locator('.toast').count(), await page.locator('.cellar-load-error').count()], [0, 0])
    store.answer(1, answer)
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, answer)
    assert.deepEqual([await page.locator('.toast').count(), await page.locator('.cellar-load-error').count()], [0, 0])
  })))
  // The load is started over while the store is asked, and the newer check says refunded, before or after the older "yes".
  for (const order of [[1, 2], [2, 1]]) {
    await missedMember({}, async (page, store) => {
      await page.reload()
      await store.asked(1)
      await goOnline(page)
      await store.asked(2)
      for (const n of order) {
        store.answer(n, n === 1 ? 'unconfirmed' : 'inactive')
        await later(1500)
        if (n === 1 && order[0] === 1) await isPro(page)
      }
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, `answered ${order}`)
    })
  }
}
