import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../../src/config.ts'
import { TAB_BAR_PX } from '../index.mjs'
import { USER_ID } from '../backend.mjs'
import { NAME_21, SAVED_UNTIL_PRO, assertNeverFree, cardFaults, expectWaitingForPro, forceQuit, fullCellar, later, looks, missedMember, outbox, segments, startMissed, typeWine, unsentGone, unsentLine, wineCard } from '../check-helpers.mjs'

export const name = 'plan: a wine the server refuses online while the screen says Pro is kept on the phone with all that was typed, says so once, and lands once when Pro is linked (#586, criteria 1 to 4 and 9)'

const TO_TRY = 'Brunello di Montalcino'

export const check = async () => {
  const all = [...looks, ...['red', 'white'].map((theme) => ({ size: '430x932', theme, textScale: 150 }))]
  await Promise.all(all.map(async (look) => {
    const where = Object.values(look).join(' ')
    const cap = fullCellar()
    await missedMember({ ...look, tabBar: 'ios', extraRoutes: cap.routes }, async (page, store, server) => {
      const picture = (state) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/kept-${where} ${state}.png`.replaceAll(' ', '-') })
      const bar = page.viewportSize().height - TAB_BAR_PX
      const said = () => page.evaluate((words) => window.said.filter((one) => one.includes(words)).length, SAVED_UNTIL_PRO)
      /** On its own the toast is whole, on screen and off the tab bar. */
      const toastFits = async (when) => {
        const toast = page.locator('.toast').filter({ hasText: SAVED_UNTIL_PRO })
        await toast.waitFor({ timeout: 3000 })
        const seen = await toast.evaluate((element) => {
          const words = document.createRange()
          words.selectNodeContents(element)
          const [outer, inner] = [element.getBoundingClientRect(), words.getBoundingClientRect()]
          return { left: outer.left, right: innerWidth - outer.right, top: outer.top, bottom: outer.bottom, spills: inner.left < outer.left - 1 || inner.right > outer.right + 1 || inner.bottom > outer.bottom + 1 }
        })
        assert.ok(seen.left >= 0 && seen.right >= 0 && seen.top >= 0 && seen.bottom <= bar && !seen.spills, `${where} ${when}: ${JSON.stringify(seen)}`)
      }
      await startMissed(page, store)
      await page.evaluate(() => (window.said = []))
      await typeWine(page, NAME_21)
      const form = page.locator('.wine-form-modal')
      await form.getByRole('slider', { name: /Enjoyment/ }).press('End')
      await form.getByRole('button', { name: 'Write a note' }).click()
      await form.getByRole('button', { name: 'Add a photo' }).click()
      await form.getByLabel('Tasting notes').fill('Violets, and a long finish')
      await form.locator('input[type=file][multiple]').setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } }) })
      await form.locator('img').first().waitFor()
      await page.locator('.wine-form-submit').click()
      await form.waitFor({ state: 'detached' })
      await toastFits('added')
      await picture('1-just-saved')
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await expectWaitingForPro(page, 1)
      await page.locator('.toast').waitFor({ state: 'detached' })
      await unsentLine(page).evaluate((element) => {
        for (let box = element.parentElement; box; box = box.parentElement) box.scrollTop = 0
      })
      await later(500)
      await picture('2-the-line')
      assert.deepEqual(await cardFaults(unsentLine(page)).then((faults) => faults.filter((fault) => !/px to tap/.test(fault))), [], where)
      const line = await unsentLine(page).boundingBox()
      assert.ok(line.y >= 0 && line.y + line.height <= bar, `${where}: the line is under the tab bar`)
      const { y, height } = await page.locator('.wine-list .wine-name').first().boundingBox()
      assert.ok(y + height * 0.75 <= bar, `${where}: the line leaves no wine on screen (name at ${y}, bar at ${bar})`)
      assert.equal((await segments(page))[0], `Tried (${FREE_WINE_LIMIT + 1})`, where)
      const intact = async (when) => {
        await wineCard(page, NAME_21).waitFor()
        const wine = await page.evaluate(([id, name]) => JSON.parse(localStorage.getItem(`decanti.cellar-outbox.v1.${id}`)).find((entry) => entry.wine.name === name).wine, [USER_ID, NAME_21])
        assert.deepEqual([wine.notes, wine.rating > 0, wine.photos.length, wine.photos[0].startsWith('data:image/')], ['Violets, and a long finish', true, 1, true], `${where} ${when}`)
        await wineCard(page, NAME_21).locator('.wine-name').click()
        const sheet = page.locator('.wine-detail-sheet')
        await sheet.getByText('Violets, and a long finish').waitFor()
        await sheet.locator('img[src^="data:image/"]').first().waitFor()
        await sheet.getByRole('button', { name: 'Close' }).first().click()
        await sheet.waitFor({ state: 'detached' })
      }
      await intact('kept')
      // Past the first retry, refused as well: nothing is said again.
      await later(6000)
      assert.ok(cap.refused > 1, `${where}: never tried again`)
      assert.equal(await said(), 1, `${where}: said once`)
      assert.equal(await page.evaluate(() => window.said.filter((one) => /point/i.test(one)).length), 1, `${where}: points once, when kept`)
      await forceQuit(page)
      await page.reload()
      await store.asked(2)
      store.answer(2, 'unconfirmed')
      await expectWaitingForPro(page, 1)
      await intact('after a force-quit')
      assert.equal(await said(), 0, `${where}: said again at launch`)
      // Mark as tried, the same way.
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.locator('.wishlist-card').filter({ hasText: TO_TRY }).getByRole('button', { name: /Mark as tried/ }).click()
      await form.waitFor()
      await page.locator('.wine-form-submit').click()
      await form.waitFor({ state: 'detached' })
      await toastFits('marked as tried')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await expectWaitingForPro(page, 2)
      await wineCard(page, TO_TRY).waitFor()
      assert.deepEqual(await segments(page), [`Tried (${FREE_WINE_LIMIT + 2})`, `Want to try (${FREE_WISHLIST_LIMIT - 1})`], where)
      assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`, `upsert ${TO_TRY}`], where)
      await page.locator('.toast').waitFor({ state: 'detached' })
      await unsentLine(page).evaluate((element) => {
        for (let box = element.parentElement; box; box = box.parentElement) box.scrollTop = 0
      })
      await later(1000)
      await picture('3-two-waiting')
      // Try again links first: nothing is sent before the store and the server have answered.
      await later(5000)
      cap.full = false
      server.set({ is_pro: true })
      const arrived = cap.arrived.length
      await page.evaluate(() => (window.said = []))
      await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
      await store.asked(3)
      await unsentLine(page).getByRole('button', { name: 'Trying…' }).waitFor()
      await picture('4-trying')
      await later(500)
      assert.equal(cap.arrived.length, arrived, `${where}: sent before it was linked`)
      store.answer(3, 'confirmed')
      await unsentGone(page)
      await later(2500)
      assert.deepEqual([await outbox(page), cap.arrived.filter((one) => one === NAME_21).length, cap.arrived.filter((one) => one === TO_TRY).length], [[], 1, 1], `${where}: once each`)
      assert.deepEqual(await page.evaluate(() => window.said), [], `${where}: points, a badge or a message again`)
      const photos = await page.evaluate(([id, name]) => JSON.parse(localStorage.getItem(`decanti.cellar-cache.v1.${id}`)).find((wine) => wine.name === name).photos, [USER_ID, NAME_21])
      assert.ok(photos.length === 1 && !photos[0].startsWith('data:'), `${where}: the photo went too`)
      await assertNeverFree(page)
    })
  }))
}
