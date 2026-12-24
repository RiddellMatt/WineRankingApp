import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { assertNeverFree, outbox, reopenLater, saveWine, savedPlan, segments, typeWine, watchForFree, withApp } from '../check-helpers.mjs'

export const name = 'limits offline: wines waiting count towards a free cellar, and Pro past 20 can still add, with no free sign (#452 B11)'

export const check = async () => {
  await withApp({ account: 'guest' }, async (page) => {
    await reopenLater(page)
    for (let n = 4; n <= FREE_WINE_LIMIT; n++) {
      await typeWine(page, `Queued ${n}`)
      await saveWine(page)
    }
    assert.deepEqual([(await segments(page))[0], (await outbox(page)).length], [`Tried (${FREE_WINE_LIMIT})`, FREE_WINE_LIMIT - 3])
    await page.locator('.limit-banner').first().waitFor()
    await page.locator('.tabs-dock button').filter({ hasText: 'Add' }).evaluate((button) => button.click())
    await page.getByRole('button', { name: 'Type it in' }).click()
    await page.locator('.pro-paywall').waitFor()
  })
  await withApp({ account: 'pro' }, async (page) => {
    await watchForFree(page)
    await reopenLater(page)
    const { plan } = await savedPlan(page)
    assert.deepEqual([plan.unconfirmedOpens, typeof plan.unconfirmedSince], [1, 'number'], 'counted as an open that could not confirm the plan')
    await typeWine(page, 'Twenty-fifth')
    await saveWine(page)
    assert.equal((await segments(page))[0], 'Tried (25)')
    await assertNeverFree(page)
  })
}
