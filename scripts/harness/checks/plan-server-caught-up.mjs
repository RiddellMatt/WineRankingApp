import assert from 'node:assert/strict'
import { favorite, isFree, isPro, later, missedMember, savedPlan } from '../check-helpers.mjs'

export const name = 'plan: once the server has caught up its answers count again: a later "free" ends Pro at once (#525, criterion 8)'

export const check = async () => {
  await missedMember({}, async (page, store, server) => {
    await page.reload()
    await store.asked(1)
    store.answer(1, 'unconfirmed')
    await later(1500)
    await favorite(page)
    await isPro(page)
    server.set({ is_pro: true })
    await favorite(page)
    await isPro(page)
    server.set({ is_pro: false })
    await favorite(page)
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
  })
}
