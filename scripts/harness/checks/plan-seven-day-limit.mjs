import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { assertNeverFree, clockStarted, holdReads, isFree, isPro, later, planServer, relaunch, savedPlan, setPlan, watchForFree, withApp } from '../check-helpers.mjs'

export const name = "plan: 7 days from the first open that can't read the profile, and a flag from an older build (#462)"

export const check = async () => {
  const DAY = 86_400_000
  const paid = { accountId: USER_ID, paid: true, proUntil: null, seenAt: NOW - 9 * DAY, unconfirmedSince: null, unconfirmedOpens: 0 }
  const since = (days) => ({ seenAt: NOW - DAY, unconfirmedSince: NOW - days * DAY, unconfirmedOpens: 3 })
  const invite = (days) => ({ seenAt: NOW - DAY, paid: false, proUntil: new Date(NOW + days * DAY).toISOString() })
  const cases = [
    // Last confirmed 9 or 90 days ago, and never unread since.
    [{}, true], [{ seenAt: NOW - 90 * DAY }, true],
    [since(6), true], [since(8), false],
    // The phone's clock was set back, a start in the future, and too many opens.
    [{ seenAt: NOW + 2 * DAY }, false], [{ unconfirmedSince: NOW + 2 * DAY, unconfirmedOpens: 1 }, false], [{ ...since(1), unconfirmedOpens: 140 }, false],
    [invite(1), true], [invite(-1), false], [{ accountId: 'someone-else' }, false],
  ]
  const server = planServer('pro')
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    await page.context().setOffline(true)
    for (const [change, pro] of cases) {
      await setPlan(page, { ...paid, ...change })
      await relaunch(page)
      await (pro ? isPro(page) : isFree(page))
    }
    // An older build's flag: Pro, with the 7 days starting at this first unread open.
    await page.evaluate(() => localStorage.removeItem('decanti.pro-plan.v1'))
    await relaunch(page)
    await isPro(page)
    assert.ok(Math.abs(await clockStarted(page) - NOW) < DAY / 2)
    assert.equal((await savedPlan(page)).plan.accountId, USER_ID)
    // Run out, then a load that says paid: Pro again, and nothing counting.
    await setPlan(page, { ...paid, ...since(8) })
    await relaunch(page)
    await isFree(page)
    await page.context().setOffline(false)
    await isPro(page)
    assert.equal((await savedPlan(page)).plan.unconfirmedSince, null)
    // Online, 9 days after the last load: Pro while the profile is still on its way.
    const held = holdReads(server)
    await setPlan(page, paid)
    await watchForFree(page)
    held.at(1)
    await page.reload()
    await held.asked
    await isPro(page)
    await later(1000)
    assert.equal((await savedPlan(page)).plan.unconfirmedSince, null, 'not unread yet')
    // No answer for 10 seconds counts as unread; the answer clears it.
    await clockStarted(page)
    held.release()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('decanti.pro-plan.v1')).unconfirmedSince === null, null, { timeout: 8000 })
    await assertNeverFree(page)
  })
}
