import assert from 'node:assert/strict'
import { DOWN, PROFILES, RUN_OUT, assertConfirmed, clockStarted, goOnline, holdReads, isFree, isPro, later, openEditProfile, planServer, setPlan, withApp } from '../check-helpers.mjs'

export const name = 'plan: a paid answer survives "online", which starts the load over only if none had come (#475)'

const isWholeProfile = (request) => request.method() === 'GET' && request.url().includes(PROFILES) && request.url().includes('referral_code')

/**
 * Closes the app, on a blank page that keeps its storage. On a busy machine the first
 * launch can still have its second profile read to make when `openApp` returns. Made
 * after `held.at`, that read was the one held, so the launch under test never got the
 * paid answer; made after `setPlan`, it cleared the clock that ran out (#908).
 */
async function closeApp(page) {
  const blank = new URL('/closed', page.url()).href
  await page.route(blank, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await page.goto(blank)
}

export const check = async () => {
  await Promise.all([
    // It had already come, so "online" leaves the load running, and its last read then fails.
    async (page, server, held, launch) => {
      held.at(2)
      await launch()
      await held.asked
      server.down = DOWN
      let asked = 0
      page.on('request', (request) => (asked += isWholeProfile(request) ? 1 : 0))
      await goOnline(page)
      await later(1000)
      assert.equal(asked, 0, 'the load was started over')
      await held.release(true)
    },
    // It comes after the new load has failed.
    async (page, server, held, launch) => {
      held.at(1)
      await launch()
      await held.asked
      server.down = DOWN
      await goOnline(page)
      await clockStarted(page, 4)
      await isFree(page)
      await held.release()
    },
    // It comes while the new load is still waiting, which then fails (#908).
    async (page, server, held, launch) => {
      held.at(1)
      await launch()
      await held.asked
      let fail
      server.down = new Promise((resolve) => (fail = resolve))
      const askedAgain = page.waitForRequest(isWholeProfile)
      await goOnline(page)
      await askedAgain
      await held.release()
      await isPro(page)
      fail(DOWN)
    },
  ].map(async (run, i) => {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      const app = page.url()
      await closeApp(page)
      await setPlan(page, RUN_OUT)
      await run(page, server, held, () => page.goto(app))
      await isPro(page)
      await later(1000)
      await isPro(page)
      await assertConfirmed(page, `case ${i}`)
      assert.equal(await (await openEditProfile(page)).inputValue(), 'Harper Ness')
    })
  }))
}
