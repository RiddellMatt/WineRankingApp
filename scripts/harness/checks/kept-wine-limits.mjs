import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { SAVED_UNTIL_PRO, expectWaitingForPro, fullCellar, isPro, later, missedMember, outbox, saveWine, startMissed, switchToSecondPerson, tab, typeWine, unsentGone, unsentLine, NAME_21 } from '../check-helpers.mjs'

export const name = 'kept wine: a large kept import costs one refused wine a send and still arrives once; after a restart without signal a new wine still says it waits for Pro (#586)'

const BACK_ONLINE = "Saved on this phone. It goes to your account when you're back online."
const COUNT = 200
/** The batch it went in, then one wine alone: its insert, and the update a refused insert is tried as. */
const PER_SEND = 3

const said = (page, words) => page.evaluate((text) => window.said.filter((one) => one.includes(text)).length, words)

export const check = async () => {
  await Promise.all([
    (async () => {
      const cap = fullCellar()
      let requests = 0
      for (const route of ['POST /rest/v1/wines', 'PATCH /rest/v1/wines']) {
        const answer = cap.routes[route]
        cap.routes[route] = (request) => (requests++, answer(request))
      }
      /** How many requests it took, once none has come for a second and a half. */
      const settled = async () => {
        let before
        do {
          before = requests
          await later(1500)
        } while (requests !== before)
        const took = requests
        requests = 0
        return took
      }
      const names = Array.from({ length: COUNT }, (_, n) => `Imported ${String(n).padStart(3, '0')}`)
      await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
        await startMissed(page, store)
        await tab(page, 'More')
        await page.getByRole('button', { name: /Import from Vivino or CellarTracker/ }).first().click()
        await page.locator('.import-sheet input[type=file]').setInputFiles({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(`Wine,Rating,Type\n${names.map((one) => `${one},4,Red`).join('\n')}\n`) })
        await page.getByRole('button', { name: `Import ${COUNT} wines` }).click()
        await page.getByText(`Added ${COUNT} wines`).waitFor()
        await page.getByRole('button', { name: 'See my cellar' }).click()
        requests = 0
        await tab(page, 'Cellar')
        await expectWaitingForPro(page, COUNT)
        // The timer's send, 5 seconds after.
        await later(5000)
        const first = await settled()
        assert.ok(first > 0 && first <= PER_SEND, `the timer's send made ${first} requests`)
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(2)
        store.answer(2, 'unknown')
        await unsentLine(page).getByRole('button', { name: 'Try again' }).waitFor()
        const second = await settled()
        assert.ok(second > 0 && second <= PER_SEND, `Try again made ${second} requests`)
        await page.reload()
        await store.asked(3)
        store.answer(3, 'unconfirmed')
        await expectWaitingForPro(page, COUNT)
        const launch = await settled()
        assert.ok(launch > 0 && launch <= 2 * PER_SEND, `the launch made ${launch} requests`)
        await expectWaitingForPro(page, COUNT)
        assert.deepEqual(await outbox(page), names.map((one) => `upsert ${one}`), 'all still queued, in order')
        cap.full = false
        server.set({ is_pro: true })
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(4)
        store.answer(4, 'confirmed')
        await unsentGone(page, 30_000)
        await later(1000)
        assert.deepEqual(await outbox(page), [])
        assert.deepEqual(cap.arrived.flatMap((one) => one.split(',')).filter((one) => one.startsWith('Imported')).sort(), names, 'each once')
      })
    })(),
    (async () => {
      const cap = fullCellar()
      // The second person on this phone is a member the server knows.
      await missedMember({ emailAccount: 'pro', extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        const offlineAdd = async (name) => {
          await page.context().setOffline(true)
          await page.evaluate(() => (window.said = []))
          await typeWine(page, name)
          await saveWine(page)
          await later(500)
        }
        await page.context().setOffline(true)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await offlineAdd('Twenty Second')
        assert.deepEqual([await said(page, SAVED_UNTIL_PRO), await said(page, BACK_ONLINE)], [1, 0], 'after a restart')
        // Another member on this phone has nothing waiting.
        await page.context().setOffline(false)
        await expectWaitingForPro(page, 2)
        await switchToSecondPerson(page)
        await later(2000)
        await tab(page, 'Cellar')
        await isPro(page)
        await offlineAdd('Theirs')
        assert.deepEqual([await said(page, SAVED_UNTIL_PRO), await said(page, BACK_ONLINE), await outbox(page, SECOND_USER_ID)], [0, 1, ['upsert Theirs']], 'the second person')
      })
    })(),
    // Once linked it is over, after another restart too.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        cap.full = false
        server.set({ is_pro: true })
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(2)
        store.answer(2, 'confirmed')
        await unsentGone(page)
        await later(1000)
        await page.context().setOffline(true)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await page.evaluate(() => (window.said = []))
        await typeWine(page, 'Twenty Second')
        await saveWine(page)
        await later(500)
        assert.deepEqual([await said(page, SAVED_UNTIL_PRO), await said(page, BACK_ONLINE)], [0, 1], 'linked')
      })
    })(),
  ])
}
