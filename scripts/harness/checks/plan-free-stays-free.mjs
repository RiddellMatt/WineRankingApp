import assert from 'node:assert/strict'
import { DOWN, goOnline, holdReads, later, planServer, relaunch, savedPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: guests and free accounts stay free with nothing saved, whatever the reads do (#475)'

export const check = async () => {
  await Promise.all(['guest', 'free'].map(async (account) => {
    const server = planServer(account)
    const held = holdReads(server)
    await withApp({ account, routes: server.routes }, async (page) => {
      const same = async () => {
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
      }
      await same()
      held.at(2)
      await page.reload()
      await held.asked
      await same()
      await goOnline(page)
      await later(1000)
      await held.release()
      await later(500)
      await same()
      server.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      await same()
      await page.context().setOffline(true)
      await relaunch(page)
      await same()
    })
  }))
}
