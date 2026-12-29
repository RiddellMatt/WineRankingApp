import assert from 'node:assert/strict'
import { buyPro, closePro, goProFromImport, heldNames, importFile, importSheet, importTitle, later, pickImport, tap, wineCard, withImport } from '../check-helpers.mjs'

export const name = 'import: wines that waited for Pro take a corrected file, and never double or overwrite what the cellar has by then (#877)'

const inSheet = (page, button) => importSheet(page).getByRole('button', { name: button, exact: true })
const said = async (page) => (await importSheet(page).innerText()).replaceAll(/\s+/g, ' ')
const toast = (page, text) => page.locator('.toast').filter({ hasText: text })
async function cancelImport(page) {
  await page.locator('.rank-reveal-backdrop').click({ position: { x: 100, y: 5 } })
  await importSheet(page).waitFor({ state: 'detached' })
}
/** The usual file with every rating at 5 out of 5. */
const corrected = () => {
  const file = importFile()
  return { ...file, buffer: Buffer.from(file.buffer.toString().replaceAll(/,(3\.5|4)$/gm, ',5')) }
}
const mine = (server) => server.rows().filter((row) => row.notes === 'Mine')

export const check = async () => {
  // Corrected after a cancelled "Go Pro", picked again: the preview's ratings go in, under the ids that were held.
  await withImport({}, async (page, server) => {
    const ids = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.includes('held-back-wines')).flatMap(([, held]) => JSON.parse(held).map((wine) => wine.id)))
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    const before = await ids()
    await cancelImport(page)
    await pickImport(page, corrected())
    await goProFromImport(page)
    assert.deepEqual(await ids(), before)
    await buyPro(page)
    await importTitle(page, 'Added 30 wines')
    assert.deepEqual([server.imported(), [...new Set(server.rows().map((row) => row.rating_enjoyment))]], [[30, 30], [10]])
  })

  // One was added on another phone and edited there. This phone still shows the cellar without it.
  await withImport({ server: { cellar: 15 } }, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    server.add(7)
    await buyPro(page)
    await importTitle(page, 'Added 29 wines')
    assert.match(await said(page), /1 wine was there already\./)
    assert.deepEqual([server.imported(), mine(server).map((row) => row.rating_enjoyment), await heldNames(page)], [[30, 30], [6], []])
    await inSheet(page, 'See my cellar').click()
    await wineCard(page, 'Import Wine 7').first().waitFor()
  })

  // The whole file came in on another phone: nothing is said to be added, on the sheet or after a launch.
  for (const relaunch of [false, true]) {
    await withImport({ server: { cellar: 15 } }, async (page, server) => {
      await pickImport(page)
      await goProFromImport(page)
      server.pro()
      for (let n = 0; n < 30; n++) server.add(n)
      const seen = []
      if (relaunch) {
        await page.reload()
        for (let n = 0; n < 12; n++) {
          await later(250)
          seen.push(...(await toast(page, /Added/).allInnerTexts()))
        }
      } else {
        await buyPro(page)
        await importTitle(page, 'Already in your cellar')
        assert.match(await said(page), /All 30 wines were there before, so nothing was added\./)
        assert.doesNotMatch(await said(page), /Added \d/)
      }
      assert.deepEqual([seen, server.batches, server.imported(), mine(server).length, await heldNames(page)], [[], 0, [30, 30], 30, []])
    })
  }

  // The cellar loads slowly after a launch, then fails to: nothing is sent before the account has said what it has.
  for (const fails of [false, true]) {
    await withImport({ server: { cellar: 15 } }, async (page, server) => {
      await pickImport(page)
      await goProFromImport(page)
      server.pro()
      server.add(7)
      let open = false
      server.before = async (request) => {
        if (request.method !== 'GET' || open) return undefined
        if (fails) return { status: 503, body: { message: 'Service Unavailable' } }
        while (!open) await later(50)
        return undefined
      }
      await page.reload()
      await later(4500)
      assert.deepEqual([server.batches, (await heldNames(page)).length], [0, 30], `fails: ${fails}`)
      open = true
      await toast(page, 'Added 29 wines to your cellar.').waitFor({ timeout: 25_000 })
      assert.deepEqual([server.imported(), mine(server).length, await heldNames(page)], [[30, 30], 1, []], `fails: ${fails}`)
    })
  }

  // A restore ends while "Import 5" is being saved: one upload after the other, nothing stays held, and a deleted one stays deleted.
  await withImport({ server: { cellar: 15 } }, async (page, server) => {
    let sending = 0
    let most = 0
    server.before = async (request) => {
      if (request.method !== 'POST') return undefined
      most = Math.max(most, ++sending)
      await later(1500)
      sending--
      return undefined
    }
    await pickImport(page)
    await goProFromImport(page)
    await page.evaluate(() => (window.harnessStoreHold = true))
    await tap(page, 'Restore purchases')
    await page.waitForFunction(() => window.harnessStoreEnd)
    await closePro(page)
    await inSheet(page, 'Import 5').click()
    await later(300)
    await page.evaluate(() => window.harnessStoreEnd())
    await importTitle(page, 'Added 30 wines')
    assert.deepEqual([server.imported(), most, server.batches, await heldNames(page)], [[30, 30], 1, 2, []])
    server.remove('Import Wine 0')
    await page.reload()
    await page.locator('.wine-card').first().waitFor()
    await later(2500)
    assert.deepEqual([server.imported(), await toast(page, /Added/).count()], [[29, 29], 0])
  })
}
