import assert from 'node:assert/strict'
import { BUSY, deleteWine, expectUnsent, forceQuit, later, outbox, unsentGone, wineCard, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'removal: kept on the phone while it is on its way, said within 12 seconds of silence, and never undone by a force-quit, a lost or late answer, or the wine being added again (#658, #536)'

const ID = '22222222-0000-4000-8000-000000000002'
const KEPT = [`delete ${ID}`]

/** The wine as the phone keeps it, for a Decanti file. */
const keptRow = (page) => page.evaluate((id) => {
  const cache = Object.keys(localStorage).find((key) => key.includes('cellar-cache'))
  return JSON.parse(localStorage.getItem(cache)).find((wine) => wine.id === id)
}, ID)
const importFile = (page, rows) => page.locator('input[type=file][accept="application/json"]').setInputFiles({ name: 'decanti.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) })

export const check = async () => {
  const removed = (page, how) => page.locator('.wine-name').filter({ hasText: 'Whispering Angel' }).count().then((count) => assert.equal(count, 0, `${how}: the wine is back`))
  await Promise.all([
    // No answer, refused, or done with the answer arriving too late to count: then a force-quit.
    ...['hung', 'refused', 'late'].map(async (how) => {
      let down = true
      const answers = { hung: () => new Promise(() => {}), refused: () => null, late: () => later(14_000) }
      const writes = wineWrites(() => (down ? answers[how]() : undefined))
      await withApp({ account: how === 'late' ? 'guest' : 'pro', routes: writes.routes }, async (page) => {
        const wine = how === 'late' ? 'Barolo Riserva' : 'Whispering Angel'
        await deleteWine(page, wine)
        assert.equal((await outbox(page)).length, 1, `${how}: not on the phone from the start`)
        await expectUnsent(page, 1, 13_500)
        await page.locator('.toast').filter({ hasText: 'Decanti will try again.' }).waitFor({ timeout: 1000 })
        // The late one reaches the account now; the phone can't know.
        await later(how === 'late' ? 3500 : 0)
        await forceQuit(page)
        down = false
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 8000 })
        await later(1500)
        assert.equal(await page.locator('.wine-name').filter({ hasText: wine }).count(), 0, `${how}: the wine is back`)
        assert.ok(writes.arrived.length >= 1, `${how}: the account never heard`)
        assert.equal(await page.locator('.cellar-load-error').count(), 0, how)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        assert.equal(await page.locator('.wine-name').filter({ hasText: wine }).count(), 0, `${how}: back at the next start`)
      })
    }),
    // Killed at once, before anything could be said.
    (async () => {
      let down = true
      const writes = wineWrites(() => (down ? new Promise(() => {}) : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await deleteWine(page, 'Whispering Angel')
        await forceQuit(page)
        down = false
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(2500)
        await removed(page, 'at once')
        assert.deepEqual([writes.arrived, await outbox(page)], [['removal'], []])
      })
    })(),
    // The connection comes back by itself: sent again without a relaunch, and once.
    (async () => {
      let tries = 0
      const writes = wineWrites(() => (++tries === 1 ? new Promise(() => {}) : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await deleteWine(page, 'Whispering Angel')
        await expectUnsent(page, 1, 13_500)
        assert.deepEqual(await outbox(page), KEPT)
        await unsentGone(page, 8000)
        await later(3000)
        assert.deepEqual([writes.tries.length, writes.arrived], [2, ['removal']])
        await removed(page, 'sent again')
      })
    })(),
    // The photos' clean-up gets no answer: the wine is out of the account, so nothing is unsent.
    (async () => {
      const writes = wineWrites(() => undefined)
      await withApp({ account: 'pro', routes: { ...writes.routes, 'POST /storage/v1/object/list/wine-photos': () => new Promise(() => {}) } }, async (page) => {
        await deleteWine(page, 'Whispering Angel')
        await later(14_000)
        assert.deepEqual([await outbox(page), writes.arrived], [[], ['removal']])
        assert.equal(await page.locator('.cellar-load-error, .toast').count(), 0)
      })
    })(),
    // Refused, so it waits in the queue, and then added again from a file: the retry mustn't take the wine (#536).
    (async () => {
      let refused = 0
      const writes = wineWrites((what) => (what === 'removal' && refused++ === 0 ? BUSY : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        const row = await keptRow(page)
        await deleteWine(page, 'Whispering Angel')
        await expectUnsent(page, 1)
        await importFile(page, [row])
        await wineCard(page, 'Whispering Angel').waitFor()
        await later(8000)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(1500)
        assert.equal(await wineCard(page, 'Whispering Angel').count(), 1, 'imported, then removed by the retry (#536)')
        assert.deepEqual([await outbox(page), writes.arrived.includes('removal')], [[], false])
      })
    })(),
    // Added again from a Decanti file while the removal is on its way: that one counts, whatever becomes of the removal.
    ...['hung', 'answered'].map(async (how) => {
      const writes = wineWrites((what) => (what !== 'removal' ? undefined : how === 'hung' ? new Promise(() => {}) : later(4000)))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        const row = await keptRow(page)
        await deleteWine(page, 'Whispering Angel')
        await importFile(page, [{ ...row, notes: 'From the file' }])
        await wineCard(page, 'Whispering Angel').waitFor()
        await later(15_000)
        assert.deepEqual(await outbox(page), [], `added again, ${how}`)
        await forceQuit(page)
        await page.reload()
        await wineCard(page, 'Whispering Angel').waitFor()
        await later(2000)
        assert.equal(await wineCard(page, 'Whispering Angel').count(), 1, `added again, ${how}`)
        assert.ok(writes.arrived.at(-1).includes('Whispering Angel'), `${how}: the wine wasn't the last to arrive`)
      })
    }),
  ])
}
