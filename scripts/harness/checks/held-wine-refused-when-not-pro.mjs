import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { ACCOUNTS } from '../backend.mjs'
import { DOWN, NAME_21, PROFILES, RUN_OUT, expectWaitingForPro, fillOutbox, fullCellar, isFree, later, missedMember, outbox, relaunch, saveWine, setPlan, startMissed, typeWine, unsentLine, wineCard, withApp } from '../check-helpers.mjs'

export const name = 'held wine: not Pro, or no longer, and the refusal is the usual one: said once, the wine gone, within 10 seconds of the free plan showing (#564, criteria 5 and 8)'

export const check = async () => {
  const dropped = async (page, how, cap, limit) => {
    const start = Date.now()
    await page.locator('.toast').filter({ hasText: "Some wines saved on this phone didn't fit in your free cellar, so they're not in your account." }).waitFor({ timeout: limit })
    await wineCard(page, NAME_21).waitFor({ state: 'detached', timeout: Math.max(1000, limit - (Date.now() - start)) }).catch((error) => { throw new Error(`${how}: still on screen\n${error.message}`) })
    assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], how)
    assert.equal(await unsentLine(page).count(), 0, how)
  }
  const addOffline = async (page) => {
    await page.context().setOffline(true)
    await typeWine(page, NAME_21)
    await saveWine(page)
    await later(1000)
  }
  await Promise.all([
    // Free with room for one, which another phone has taken since. No store check holds this up.
    (async () => {
      const cap = fullCellar()
      ACCOUNTS.oneLeft = { ...ACCOUNTS.free, tried: FREE_WINE_LIMIT - 1 }
      try {
        await withApp({ account: 'oneLeft', store: true, routes: cap.routes }, async (page) => {
          await page.waitForLoadState('networkidle')
          await addOffline(page)
          await page.context().setOffline(false)
          await dropped(page, 'free', cap, 10_000)
        })
      } finally {
        delete ACCOUNTS.oneLeft
      }
    })(),
    ...['inactive', 'unknown'].map(async (answer) => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await addOffline(page)
        await page.context().setOffline(false)
        await expectWaitingForPro(page, 1)
        await page.reload()
        await store.asked(2)
        await expectWaitingForPro(page, 1)
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, answer)
        // Past the retry after 5 seconds: the next is 15 later.
        await later(7000)
        store.answer(2, answer)
        await isFree(page)
        await dropped(page, answer, cap, 5000)
      })
    }),
    // The 7 days ran out while the profile couldn't be read. Only its whole read fails: the cellar's load asks that table for one column first.
    (async () => {
      const cap = fullCellar()
      let down = false
      const unread = ({ url }) => (down && url.searchParams.get('select')?.includes('referral_code') ? DOWN : undefined)
      await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: unread } }, async (page, store) => {
        await startMissed(page, store)
        await addOffline(page)
        await setPlan(page, RUN_OUT)
        down = true
        await relaunch(page)
        await isFree(page)
        await page.context().setOffline(false)
        await dropped(page, 'ran out', cap, 10_000)
      })
    })(),
    // Refused for another reason: dropped under Pro as ever, and the held wine stays.
    (async () => {
      const cap = fullCellar()
      cap.reject = 'Bad Words'
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await fillOutbox(page, ['Bad Words'])
        await page.reload()
        await store.asked(2)
        store.answer(2, 'unconfirmed')
        await page.locator('.toast').filter({ hasText: "Some changes saved on this phone couldn't be saved to your account." }).waitFor()
        await wineCard(page, 'Bad Words').waitFor({ state: 'detached' })
        assert.deepEqual(await outbox(page), [], 'other refusal')
      })
    })(),
  ])
}
