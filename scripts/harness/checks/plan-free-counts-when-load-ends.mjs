import assert from 'node:assert/strict'
import { RUN_OUT, assertConfirmed, goOnline, holdReads, isFree, isPro, later, planServer, savedPlan, setPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: free counts when its load ends, and an older paid answer never undoes it (#475)'

export const check = async () => {
  // The first read says paid and the second free, or both say free.
  for (const paidFirst of [true, false]) {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      if (!paidFirst) server.set({ is_pro: false })
      held.at(2)
      await page.reload()
      await held.asked
      await later(1000)
      await isPro(page)
      await assertConfirmed(page, 'free is not used before the load ends')
      server.set({ is_pro: false })
      await held.release(true)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  }
  // A paid read from before, answering while the newer load that heard "free" is still going, then after it.
  for (const finished of [false, true]) {
    const server = planServer('pro')
    const older = holdReads(server)
    const newer = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      await setPlan(page, RUN_OUT)
      older.at(1)
      await page.reload()
      await older.asked
      server.set({ is_pro: false })
      newer.at(2)
      await goOnline(page)
      await newer.asked
      if (finished) {
        await newer.release()
        await later(500)
      }
      const before = await savedPlan(page)
      await older.release()
      await later(1000)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), before)
      if (!finished) await newer.release()
      await later(500)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  }
}
