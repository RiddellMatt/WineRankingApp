import assert from 'node:assert/strict'
import { openPaywall } from '../index.mjs'
import { DOWN, goOnline, holdReads, holdStoreChecks, isPro, later, planServer, savedPlan, tap, withApp } from '../check-helpers.mjs'

export const name = 'plan: a load started over during the store check doesn\'t lose a restored Pro to its late "yes" (#475)'

export const check = async () => {
  // "online" starts the load over, and the new one reads before the server has Pro.
  const server = planServer('free')
  const launch = holdReads(server)
  const own = holdReads(server)
  const again = holdReads(server)
  await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
    const store = await holdStoreChecks(page)
    launch.at(1)
    await page.reload()
    await launch.asked
    await openPaywall(page)
    own.at(1, DOWN)
    await tap(page, 'Restore purchases')
    await own.asked
    await isPro(page)
    own.release()
    await later(500)
    launch.release()
    await store.asked(1)
    again.at(1)
    await goOnline(page)
    await again.asked
    store.answer(1, true)
    await later(500)
    server.down = DOWN
    again.release()
    await store.asked(2)
    store.answer(2, false)
    await later(1500)
    await isPro(page)
    assert.equal((await savedPlan(page)).flag, 'active', 'the load was started over')
  })
}
