import assert from 'node:assert/strict'
import { openPaywall } from '../index.mjs'
import { holdStoreChecks, isPro, later, planServer, savedPlan, tap, withApp } from '../check-helpers.mjs'

export const name = 'plan: the store check says yes and the next read free, and a restored Pro stays (#475)'

export const check = async () => {
  const free = planServer('free')
  await withApp({ account: 'free', store: true, routes: free.routes }, async (page) => {
    const store = await holdStoreChecks(page)
    await page.reload()
    await store.asked(1)
    await openPaywall(page)
    await tap(page, 'Restore purchases')
    await isPro(page)
    await later(500)
    store.answer(1, true)
    await later(1500)
    await isPro(page)
    assert.equal((await savedPlan(page)).flag, 'active', 'the read after it says free')
  })
}
