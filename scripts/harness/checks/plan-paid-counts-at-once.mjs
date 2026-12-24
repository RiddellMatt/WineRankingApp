import assert from 'node:assert/strict'
import { NOW } from '../backend.mjs'
import { DAY, DOWN, RUN_OUT, assertConfirmed, clockStarted, holdReads, isPro, later, planServer, relaunch, setPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: a launch read that says paid counts at once, while the next is still out (#475)'

export const check = async () => {
  // The clock has run out, or none is running.
  await Promise.all([true, false].map(async (ranOut) => {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      if (ranOut) await setPlan(page, RUN_OUT)
      held.at(2)
      await page.reload()
      await held.asked
      await isPro(page)
      await assertConfirmed(page, 'at once')
      if (ranOut) return
      await later(11_000)
      await assertConfirmed(page, 'after 10 seconds')
      // Closed before the second read ever answered.
      server.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      await isPro(page)
      assert.ok(Math.abs(await clockStarted(page) - NOW) < DAY / 2)
    })
  }))
}
