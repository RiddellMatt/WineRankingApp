import assert from 'node:assert/strict'
import { goOnline, holdStoreChecks, isFree, later, planServer, savedPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: a load that was started over never brings Pro back past a newer "free" (#475)'

export const check = async () => {
  const server = planServer('free')
  await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
    const store = await holdStoreChecks(page)
    await page.reload()
    await store.asked(1)
    await isFree(page)
    await goOnline(page)
    // The new load has read "free" after the first one asked the store.
    await store.asked(2)
    store.answer(2, false)
    await later(1000)
    store.answer(1, true)
    await later(1500)
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
  })
}
