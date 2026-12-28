import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { NAME_21, expectWaitingForPro, fullCellar, later, missedMember, saveWine, segments, startMissed, typeWine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: importing a Decanti file meanwhile saves what it brought, and the held wine goes on waiting (#564)'

export const check = async () => {
  await Promise.all(['another wine', 'the held wine too'].map(async (what) => {
    const cap = fullCellar()
    await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await later(1000)
      await page.context().setOffline(false)
      await expectWaitingForPro(page, 1)
      const wishlist = async () => Number((await segments(page))[1].match(/\d+/)[0])
      const before = await wishlist()
      const rows = await page.evaluate((key) => {
        const [{ wine }] = JSON.parse(localStorage.getItem(key))
        return [wine, { ...wine, id: crypto.randomUUID(), name: 'Imported One', status: 'wishlist' }]
      }, `decanti.cellar-outbox.v1.${USER_ID}`)
      const file = what === 'another wine' ? [rows[1]] : [{ ...rows[0], notes: 'From the file' }, rows[1]]
      await page.locator('input[type=file][accept="application/json"]').setInputFiles({ name: 'decanti.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
      await later(2500)
      assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /Decanti export|didn't fit/, what)
      assert.ok(cap.arrived.some((names) => names.includes('Imported One')), `${what}: not saved`)
      const check = async (when) => {
        await page.locator('.cellar-segment-btn').nth(0).click()
        await wineCard(page, NAME_21).waitFor()
        assert.equal(await wishlist(), before + 1, `${what} ${when}`)
        await expectWaitingForPro(page, 1)
        const queued = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `decanti.cellar-outbox.v1.${USER_ID}`)
        assert.deepEqual(queued.map(({ wine }) => [wine.name, wine.notes === 'From the file']), [[NAME_21, what !== 'another wine']], `${what} ${when}`)
      }
      await check('imported')
      await page.reload()
      await store.asked(2)
      store.answer(2, 'unconfirmed')
      await expectWaitingForPro(page, 1)
      await check('started again')
    })
  }))
}
