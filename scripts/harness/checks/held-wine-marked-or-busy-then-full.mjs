import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { NAME_21, assertNeverFree, expectWaitingForPro, fullCellar, later, missedMember, outbox, saveWine, segments, startMissed, typeWine, unsentGone, unsentLine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: a wine to try marked as tried offline, and an online save the busy server then calls one too many, wait as well (#564, criteria 2 and 4)'

export const check = async () => {
  await Promise.all(['marked offline', 'busy, then full'].map(async (how) => {
    const offline = how === 'marked offline'
    const cap = fullCellar()
    await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
      await startMissed(page, store)
      const name = offline ? 'Brunello di Montalcino' : NAME_21
      if (offline) {
        await page.context().setOffline(true)
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.locator('.wishlist-card').filter({ hasText: name }).getByRole('button', { name: /Mark as tried/ }).click()
        await page.locator('.wine-form-modal').waitFor()
        await saveWine(page)
        await later(1000)
        await page.context().setOffline(false)
      } else {
        cap.busy = 1
        await typeWine(page, name)
        await saveWine(page)
      }
      await expectWaitingForPro(page, 1)
      // Past the first retry, which is told the cellar is full.
      await later(7000)
      assert.ok(cap.refused > 0, `${how}: never refused`)
      await expectWaitingForPro(page, 1)
      await page.locator('.cellar-segment-btn').nth(0).click()
      await wineCard(page, name).waitFor()
      assert.deepEqual(await outbox(page), [`upsert ${name}`], how)
      assert.equal((await segments(page))[0], `Tried (${FREE_WINE_LIMIT + 1})`, how)
      assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, how)
      await assertNeverFree(page)
      // The server catches up by itself, and the next try is enough.
      cap.full = false
      await page.evaluate(() => (window.said = []))
      await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
      await store.asked(2)
      store.answer(2, 'unconfirmed')
      await unsentGone(page)
      await later(2000)
      assert.deepEqual([await outbox(page), cap.arrived.filter((one) => one === name).length, await page.evaluate(() => window.said)], [[], 1, []], how)
    })
  }))
}
