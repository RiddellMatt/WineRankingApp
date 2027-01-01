import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { NAME_21, assertNeverFree, deleteWine, expectWaitingForPro, fullCellar, later, looks, missedMember, outbox, saveWine, startMissed, typeWine, unsentGone, unsentLine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: a 21st wine added offline by a member the server missed stays, with all that was typed, through a force-quit, and lands once when the purchase does (#564, criteria 1, 3 and 4)'

export const check = async () => {
  await Promise.all(looks.map(async (look) => {
    const where = Object.values(look).join(' ')
    const cap = fullCellar()
    await missedMember({ ...look, extraRoutes: cap.routes }, async (page, store, server) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      const form = page.locator('.wine-form-modal')
      await form.getByRole('slider', { name: /Enjoyment/ }).press('End')
      await form.getByRole('button', { name: 'Write a note' }).click()
      await form.getByRole('button', { name: 'Add a photo' }).click()
      await form.getByLabel('Tasting notes').fill('Violets, and a long finish')
      await form.locator('input[type=file][multiple]').setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } }) })
      await form.locator('img').first().waitFor()
      await saveWine(page)
      // Behind it in the queue: an edit and a removal.
      await page.getByRole('button', { name: /^(Unf|F)avorite Barolo Riserva/ }).first().click()
      await deleteWine(page, 'Whispering Angel')
      await later(1000)
      await page.evaluate(() => (window.said = []))
      await page.context().setOffline(false)
      await expectWaitingForPro(page, 1)
      await unsentLine(page).getByRole('button', { name: 'Try again' }).waitFor()
      assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], where)
      assert.deepEqual([cap.arrived.includes('Barolo Riserva'), cap.arrived.includes('removal')], [true, true], `${where}: the changes behind it`)
      const intact = async (when) => {
        await wineCard(page, NAME_21).waitFor()
        const [{ wine }] = await page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.cellar-outbox.v1.${id}`)), USER_ID)
        assert.deepEqual([wine.name, wine.notes, wine.rating > 0, wine.photos.length, wine.photos[0].startsWith('data:image/')], [NAME_21, 'Violets, and a long finish', true, 1, true], `${where} ${when}`)
        await wineCard(page, NAME_21).locator('.wine-name').click()
        const sheet = page.locator('.wine-detail-sheet')
        await sheet.getByText('Violets, and a long finish').waitFor()
        await sheet.locator('img[src^="data:image/"]').first().waitFor()
        await sheet.getByRole('button', { name: 'Close' }).first().click()
        await sheet.waitFor({ state: 'detached' })
        assert.deepEqual(await page.evaluate(() => window.said.filter((words) => !/back online|saved on this phone/i.test(words))), [], `${where} ${when}: said`)
        await assertNeverFree(page)
        if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/held-${where} ${when}.png`.replaceAll(' ', '-') })
      }
      await later(1500)
      await intact('reconnected')
      await page.reload()
      await store.asked(2)
      store.answer(2, 'unconfirmed')
      await expectWaitingForPro(page, 1)
      await intact('started again')
      // Linked at last: the next launch's check confirms it, and nobody taps anything.
      await page.reload()
      await store.asked(3)
      await expectWaitingForPro(page, 1)
      // Past the retry after 5 seconds: the next is 15 later, so only the answer can send it now.
      await later(7000)
      cap.full = false
      server.set({ is_pro: true })
      const asked = Date.now()
      store.answer(3, 'confirmed')
      await unsentGone(page, 3000)
      assert.ok(Date.now() - asked < 3000, where)
      await later(2500)
      assert.deepEqual([await outbox(page), cap.arrived.filter((name) => name === NAME_21).length], [[], 1], `${where}: once`)
      assert.deepEqual(await page.evaluate(() => window.said), [], `${where}: points, a badge or a toast again`)
      assert.equal(await wineCard(page, NAME_21).count(), 1, where)
      await assertNeverFree(page)
    })
  }))
}
