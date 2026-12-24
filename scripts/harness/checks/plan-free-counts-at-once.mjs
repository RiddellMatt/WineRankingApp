import assert from 'node:assert/strict'
import { isFree, planServer, relaunch, savedPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: an answer of free counts at once and on the next offline launch (#462)'

export const check = async () => {
  const server = planServer('pro')
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    server.set({ is_pro: false })
    await page.reload()
    await isFree(page)
    assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    await page.context().setOffline(true)
    await relaunch(page)
    await isFree(page)
  })
}
