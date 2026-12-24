import assert from 'node:assert/strict'
import { NOW } from '../backend.mjs'
import { DOWN, assertConfirmed, assertNeverFree, clockStarted, favorite, isFree, isPro, later, missedMember, savedPlan, setPlan, watchForFree } from '../check-helpers.mjs'

export const name = 'plan: a "free" read after the launch could not read the profile goes to the store first (#525)'

export const check = async () => {
  await Promise.all(['unconfirmed', 'inactive', 'unknown'].map((answer) => missedMember({}, async (page, store, server) => {
    server.down = DOWN
    await watchForFree(page)
    await page.reload()
    await clockStarted(page)
    await isPro(page)
    // The server is back, and a save reads the profile before anyone taps "Try again".
    server.down = undefined
    await favorite(page)
    await store.asked(1)
    await isPro(page)
    await assertNeverFree(page)
    assert.equal((await savedPlan(page)).flag, 'active', answer)
    store.answer(1, answer)
    await later(1500)
    if (answer === 'unconfirmed') {
      await assertConfirmed(page, answer)
      await assertNeverFree(page)
    } else {
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, answer)
    }
  })))
  // Past the 7 days there is no saved plan left to hold: free without waiting for the store.
  await missedMember({}, async (page, store, server) => {
    await setPlan(page, { unconfirmedSince: NOW - 8 * 86_400_000, unconfirmedOpens: 3 })
    server.down = DOWN
    await page.reload()
    await isFree(page)
    server.down = undefined
    await favorite(page)
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
  })
}
