import assert from 'node:assert/strict'
import { openPaywall } from '../index.mjs'
import { DOWN, holdReads, isFree, isPro, later, planServer, savedPlan, tap, withApp } from '../check-helpers.mjs'

export const name = 'plan: a restore the server never heard of survives a slow launch read (#462)'

export const check = async () => {
  // Which launch read is still out, and how the restore's own reload ends.
  for (const [slow, reload] of [[2, 'slower'], [2, 'fails'], [1, 'slower']]) {
    const free = planServer('free')
    const launch = holdReads(free)
    const own = holdReads(free)
    await withApp({ account: 'free', store: true, routes: free.routes }, async (page) => {
      launch.at(slow)
      await page.reload()
      await launch.asked
      await openPaywall(page)
      own.at(1, reload === 'fails' ? DOWN : undefined)
      await tap(page, 'Restore purchases')
      await own.asked
      await isPro(page)
      if (reload === 'fails') own.release()
      await later(500)
      launch.release()
      await later(1000)
      if (reload === 'slower') own.release()
      await later(1000)
      const where = `launch read ${slow}, reload ${reload}`
      assert.equal((await savedPlan(page)).flag, 'active', where)
      assert.equal(await page.getByRole('button', { name: 'Stats (Pro feature)' }).count(), 0, where)
      // The next start asks again, and free is free.
      await page.reload()
      await isFree(page)
      assert.equal((await savedPlan(page)).flag, null, where)
    })
  }
}
