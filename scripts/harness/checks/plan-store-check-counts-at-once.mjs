import assert from 'node:assert/strict'
import { DOWN, PROFILES, assertConfirmed, goOnline, holdReads, isFree, isPro, later, planServer, withApp } from '../check-helpers.mjs'

export const name = 'plan: Pro the store check confirms counts at once (#475)'

export const check = async () => {
  // What the read after it says, and which step never ends. The last case is started over during the store check.
  const cases = [['paid', 'device'], ['fails', 'device'], ['paid', 'last'], ['fails', 'last'], ['held', 'confirming'], ['fails', 'store']]
  await Promise.all(cases.map(async ([confirming, stuck]) => {
    const where = `confirming read ${confirming}, ${stuck} step held`
    const server = planServer('free')
    const held = holdReads(server)
    let deviceHeld = false
    server.routes['POST /rest/v1/rpc/register_my_device'] = () => (deviceHeld ? new Promise(() => {}) : { status: 200, body: null })
    await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
      let storeAsked
      const asked = new Promise((resolve) => (storeAsked = resolve))
      let storeSays
      const answered = new Promise((resolve) => (storeSays = resolve))
      await page.exposeFunction('harnessReconcile', async () => {
        storeAsked()
        await answered
        server.set({ is_pro: true })
        return true
      })
      deviceHeld = stuck === 'device'
      if (stuck === 'last') held.at(3)
      if (stuck === 'confirming') held.at(2)
      // Only the read that confirms fails: the first one asked from here on.
      const route = server.routes[PROFILES]
      let failNext = false
      server.routes[PROFILES] = async (request) => {
        const whole = request.method === 'GET' && new URL(request.url).searchParams.get('select')?.includes('referral_code')
        const answer = await route(request)
        if (!whole || !failNext) return answer
        if (stuck !== 'store') failNext = false
        return DOWN
      }
      await page.reload()
      await asked
      await isFree(page)
      failNext = confirming === 'fails'
      if (stuck === 'store') {
        await goOnline(page)
        await later(1000)
      }
      storeSays()
      await isPro(page).catch(() => assert.fail(`still free: ${where}`))
      if (stuck === 'last' || stuck === 'confirming') await held.asked
      await later(500)
      await isPro(page)
      await assertConfirmed(page, where)
    })
  }))
}
