import assert from 'node:assert/strict'
import { DOWN, RUN_OUT, assertConfirmed, clockStarted, goOnline, holdReads, isFree, isPro, later, openEditProfile, planServer, setPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: a paid answer survives "online" starting the load over (#475)'

export const check = async () => {
  await Promise.all([
    // It had already come.
    async (page, server, held) => {
      held.at(2)
      await page.reload()
      await held.asked
      server.down = DOWN
      await goOnline(page)
      await later(1000)
      await held.release(true)
    },
    // It comes after the new load has failed.
    async (page, server, held) => {
      held.at(1)
      await page.reload()
      await held.asked
      server.down = DOWN
      await goOnline(page)
      await clockStarted(page, 4)
      await isFree(page)
      await held.release()
    },
  ].map(async (run, i) => {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      await setPlan(page, RUN_OUT)
      await run(page, server, held)
      await isPro(page)
      await later(1000)
      await isPro(page)
      await assertConfirmed(page, `case ${i}`)
      assert.equal(await (await openEditProfile(page)).inputValue(), 'Harper Ness')
    })
  }))
}
