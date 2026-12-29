import assert from 'node:assert/strict'
import { buyPro, goProFromImport, heldNames, importFile, importSheet, importTitle, later, pickImport, withImport } from '../check-helpers.mjs'

export const name = 'import: bought, then the app is killed, the upload fails or the server missed it: the wines still go in once (#877)'

const NOT_YET = "Your wines aren't in yet"
const said = async (page) => (await importSheet(page).innerText()).replaceAll(/\s+/g, ' ')
const arrived = (page, count) => page.locator('.toast').filter({ hasText: `Added ${count.toLocaleString('en-US')} wines to your cellar.` }).waitFor({ timeout: 20_000 })

export const check = async () => {
  // Killed while Apple's sheet is up: charged, and not charged.
  for (const charged of [true, false]) {
    await withImport({}, async (page, server) => {
      await pickImport(page)
      await goProFromImport(page)
      await page.evaluate(() => (window.harnessStoreHold = true))
      await buyPro(page)
      await page.waitForFunction(() => window.harnessStoreEnd)
      await page.exposeFunction('harnessReconcile', () => {
        if (charged) server.pro()
        return charged ? 'confirmed' : 'inactive'
      })
      await page.reload()
      if (charged) await arrived(page, 30)
      else {
        await page.locator('.wine-card').first().waitFor()
        await later(2000)
      }
      assert.deepEqual([server.imported(), (await heldNames(page)).length], charged ? [[30, 30], 0] : [[0, 0], 30], `charged: ${charged}`)
    })
  }

  // The store said yes and the server doesn't have it: kept, and in on a launch after it does.
  await withImport({ linked: false }, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, NOT_YET)
    await later(1500)
    await importTitle(page, NOT_YET)
    assert.match(await said(page), /30 wines couldn't reach your account. They're kept on this phone and go in by themselves/)
    assert.doesNotMatch(await said(page), /Added|Free cellar is full|Go Pro/)
    assert.deepEqual([server.imported(), (await heldNames(page)).length], [[0, 0], 30])
    server.pro()
    await page.reload()
    await arrived(page, 30)
    assert.deepEqual([server.imported(), await heldNames(page)], [[30, 30], []])
  })

  // The upload is cut off after its first 500, then the app opens again.
  await withImport({}, async (page, server) => {
    await pickImport(page, importFile(700))
    await goProFromImport(page)
    server.fail(2)
    await buyPro(page)
    await importTitle(page, NOT_YET)
    assert.doesNotMatch(await said(page), /Service Unavailable|503/)
    assert.deepEqual([server.imported(), (await heldNames(page)).length], [[500, 500], 700])
    server.fail(0)
    await page.reload()
    await arrived(page, 700)
    assert.deepEqual([server.imported(), server.total(), await heldNames(page)], [[700, 700], 720, []])
  })

  // The connection drops as the store answers.
  await withImport({}, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    await page.evaluate(() => (window.harnessStoreHold = true))
    await buyPro(page)
    await page.waitForFunction(() => window.harnessStoreEnd)
    await page.context().setOffline(true)
    await page.evaluate(() => window.harnessStoreEnd())
    await importTitle(page, NOT_YET)
    assert.equal((await heldNames(page)).length, 30)
    await page.context().setOffline(false)
    await page.reload()
    await arrived(page, 30)
    assert.deepEqual(server.imported(), [30, 30])
  })

  // No room on the phone either: it says so, and Try again works.
  await withImport({}, async (page, server) => {
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('held-back-wines')) throw new DOMException('full', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    })
    await pickImport(page)
    await goProFromImport(page)
    server.fail(1)
    await buyPro(page)
    await importTitle(page, NOT_YET)
    assert.match(await said(page), /no room to keep them/)
    assert.doesNotMatch(await said(page), /kept on this phone/)
    await later(800)
    server.fail(0)
    await importSheet(page).getByRole('button', { name: 'Try again' }).click()
    await importTitle(page, 'Added 30 wines')
    assert.deepEqual(server.imported(), [30, 30])
  })
}
