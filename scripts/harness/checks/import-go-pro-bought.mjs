import assert from 'node:assert/strict'
import { buyPro, closePro, goProFromImport, heldNames, importFile, importSheet, importTitle, later, pickImport, proSheetOf, tap, wineCard, withImport } from '../check-helpers.mjs'

export const name = 'import: "Go Pro, import all" and buying brings every picked wine in once, whatever was tapped before (#877)'

const inSheet = (page, button) => importSheet(page).getByRole('button', { name: button, exact: true })
/** Every wine of the file is in the cellar once, and the phone holds none. */
async function allIn(page, server, count, total, where) {
  assert.deepEqual([server.imported(), server.total(), await heldNames(page)], [[count, count], total, []], where)
}
async function added(page, count) {
  await importTitle(page, `Added ${count} wines`)
  assert.equal(await inSheet(page, 'Go Pro').count(), 0)
  assert.equal(await proSheetOf(page).count(), 0)
}

const cases = {
  '20 of 20': [{}, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    assert.equal((await heldNames(page)).length, 30, 'held before the purchase')
    // Apple's sheet stays up, then the upload takes a moment.
    await page.evaluate(() => {
      window.harnessStoreHold = true
      window.titles = []
      new MutationObserver(() => window.titles.push(document.querySelector('#import-title')?.textContent)).observe(document, { childList: true, subtree: true, characterData: true })
    })
    await buyPro(page)
    await page.waitForFunction(() => window.harnessStoreEnd)
    assert.deepEqual(server.imported(), [0, 0])
    await page.evaluate(() => window.harnessStoreEnd())
    await added(page, 30)
    assert.deepEqual(await page.evaluate(() => [...new Set(window.titles)]), ['30 wines from your spreadsheet', 'Importing…', 'Added 30 wines'])
    await inSheet(page, 'See my cellar').click()
    await page.getByRole('navigation').getByRole('button', { name: 'Cellar', exact: true }).first().click()
    await wineCard(page, 'Import Wine 7').first().waitFor()
    return [30, 50]
  }],
  '15 of 20': [{ cellar: 15 }, async (page) => {
    await pickImport(page)
    await inSheet(page, 'Import 5').waitFor()
    await goProFromImport(page)
    await buyPro(page)
    await added(page, 30)
    return [30, 45]
  }],
  restore: [{}, async (page) => {
    await pickImport(page)
    await goProFromImport(page)
    await tap(page, 'Restore purchases')
    await added(page, 30)
    return [30, 50]
  }],
  '"Go Pro" twice': [{ cellar: 15 }, async (page) => {
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    await goProFromImport(page)
    await buyPro(page)
    await added(page, 30)
    return [30, 45]
  }],
  '"Go Pro", close, "Import 5", then buy on the last step': [{ cellar: 15 }, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    await inSheet(page, 'Import 5').click()
    await importTitle(page, 'Added 5 wines')
    assert.deepEqual([server.imported(), (await heldNames(page)).length], [[5, 5], 25])
    await goProFromImport(page, 'Go Pro')
    await closePro(page)
    // Closing leaves them held, and the sheet as it was.
    await importTitle(page, 'Added 5 wines')
    assert.equal((await heldNames(page)).length, 25)
    await goProFromImport(page, 'Go Pro')
    await buyPro(page)
    await added(page, 25)
    return [30, 45]
  }],
  '"Keep for later", then the same file and "Go Pro"': [{}, async (page) => {
    await pickImport(page)
    await inSheet(page, 'Keep for later').click()
    await importTitle(page, 'Saved for later')
    await inSheet(page, 'See my cellar').click()
    await pickImport(page)
    await goProFromImport(page)
    await buyPro(page)
    await added(page, 30)
    return [30, 50]
  }],
  '"Keep for later" twice': [{}, async (page) => {
    for (const last of [false, true]) {
      await pickImport(page)
      await inSheet(page, 'Keep for later').click()
      await importTitle(page, 'Saved for later')
      if (!last) await inSheet(page, 'See my cellar').click()
    }
    assert.equal((await heldNames(page)).length, 30)
    await goProFromImport(page, 'Go Pro')
    await buyPro(page)
    await added(page, 30)
    return [30, 50]
  }],
  'wines deleted, the file imported again, then bought': [{ cellar: 15 }, async (page, server) => {
    await pickImport(page)
    await inSheet(page, 'Import 5').click()
    await importTitle(page, 'Added 5 wines')
    await inSheet(page, 'See my cellar').click()
    // Two of them, and one of the older ones, are deleted.
    for (const gone of ['Import Wine 1', 'Import Wine 3', 'Barolo Riserva']) server.remove(gone)
    await page.reload()
    await page.locator('.wine-card').first().waitFor()
    await later(1500)
    await pickImport(page)
    await inSheet(page, 'Import 3').click()
    await importTitle(page, 'Added 3 wines')
    await goProFromImport(page, 'Go Pro')
    await buyPro(page)
    await importTitle(page, 'Added 24 wines')
    return [30, 44]
  }],
  'more wines than the phone can keep': [{ cellar: 15 }, async (page) => {
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('held-back-wines')) throw new DOMException('full', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    })
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    const said = async () => (await importSheet(page).innerText()).replaceAll(/\s+/g, ' ')
    assert.doesNotMatch(await said(), /stay on this device/)
    assert.match(await said(), /This phone has no room to keep the rest for later/)
    await goProFromImport(page)
    await buyPro(page)
    await added(page, 30)
    return [30, 45]
  }],
  'a file that fits, and an account that is Pro': [{ cellar: 15 }, async (page, server) => {
    await pickImport(page, importFile(3))
    assert.equal(await inSheet(page, 'Go Pro, import all').count(), 0)
    await inSheet(page, 'Import 3 wines').click()
    await importTitle(page, 'Added 3 wines')
    await inSheet(page, 'See my cellar').click()
    server.pro()
    await page.reload()
    await page.locator('.wine-card').first().waitFor()
    await later(1500)
    await pickImport(page)
    await inSheet(page, 'Import 27 wines').click()
    await importTitle(page, 'Added 27 wines')
    return [30, 45]
  }],
}

export const check = async () => {
  for (const [where, [server, run]] of Object.entries(cases)) {
    await withImport({ server }, async (page, database) => {
      const [count, total] = await run(page, database).catch((error) => assert.fail(`${where}: ${error.message}`))
      await later(500)
      await allIn(page, database, count, total, where)
    })
  }
}
