import assert from 'node:assert/strict'
import { buyPro, closePro, goProFromImport, heldNames, importFile, importSheet, importTitle, later, pickImport, proSheetOf, tap, withImport } from '../check-helpers.mjs'

export const name = 'import: closing, failing or waiting after "Go Pro, import all" imports nothing and loses nothing (#877)'

const inSheet = (page, button) => importSheet(page).getByRole('button', { name: button, exact: true })
/** Answers the stand-in store's sheet: a message fails it, null closes it. */
async function answerStore(page, answer) {
  await page.evaluate(() => {
    window.harnessStoreHold = true
    window.harnessStoreEnd = undefined
  })
  await buyPro(page)
  await page.waitForFunction(() => window.harnessStoreEnd)
  await page.evaluate((said) => window.harnessStoreEnd(said), answer)
}
const PENDING = 'The payment is pending.'

export const check = async () => {
  await withImport({ server: { cellar: 15 } }, async (page, server) => {
    await pickImport(page)
    const before = await importSheet(page).innerText()
    const ways = {
      close: () => closePro(page),
      backdrop: () => page.locator('.pro-paywall-backdrop').click({ position: { x: 100, y: 5 } }),
      swipe: async () => {
        const { x, y } = await proSheetOf(page).locator('.sheet-grabber').boundingBox()
        await page.mouse.move(x + 5, y + 2)
        await page.mouse.down()
        await page.mouse.move(x + 5, y + 400, { steps: 5 })
        await page.mouse.up()
      },
      "cancel in Apple's sheet": async () => {
        await answerStore(page, null)
        await proSheetOf(page).locator('.pro-paywall-cta:enabled').waitFor()
        assert.equal(await proSheetOf(page).locator('.form-error').count(), 0)
        await closePro(page)
      },
      'a purchase that fails': async () => {
        await answerStore(page, 'The store is down.')
        await proSheetOf(page).getByText('The store is down.').waitFor()
        await closePro(page)
      },
      'a restore that fails': async () => {
        await page.evaluate(() => {
          window.harnessStoreHold = true
          window.harnessStoreEnd = undefined
        })
        await tap(page, 'Restore purchases')
        await page.waitForFunction(() => window.harnessStoreEnd)
        await page.evaluate(() => window.harnessStoreEnd('No purchases to restore.'))
        await proSheetOf(page).getByText('No purchases to restore.').waitFor()
        await closePro(page)
      },
    }
    for (const [way, leave] of Object.entries(ways)) {
      await goProFromImport(page)
      await leave()
      await proSheetOf(page).waitFor({ state: 'detached' })
      await later(300)
      assert.deepEqual([await importSheet(page).innerText(), server.imported(), server.batches, (await heldNames(page)).length], [before, [0, 0], 0, 30], way)
      assert.ok(await page.evaluate(() => document.documentElement.classList.contains('app-scroll-locked')), `${way}: the page behind stays still`)
    }
    // Another file: this one's wines go, and only these.
    await inSheet(page, 'Choose a different file').click()
    assert.deepEqual(await heldNames(page), [])
    await pickImport(page, importFile(8, 'Other Wine'))
    await inSheet(page, 'Import 5').click()
    await importTitle(page, 'Added 5 wines')
    await inSheet(page, 'See my cellar').click()
    await importSheet(page).waitFor({ state: 'detached' })
    assert.ok(!(await page.evaluate(() => document.documentElement.classList.contains('app-scroll-locked'))), 'the page moves again')
    assert.equal((await heldNames(page)).length, 3)
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    assert.equal((await heldNames(page)).length, 33)
    await inSheet(page, 'Choose a different file').click()
    assert.deepEqual([(await heldNames(page)).length, (await heldNames(page)).every((each) => each.startsWith('Other Wine'))], [3, true], 'held by the import before')
    // Cancelled after "Go Pro": they still go in later (Matt, 2026-12-29), and it says how many.
    await pickImport(page)
    await goProFromImport(page)
    await closePro(page)
    await page.locator('.rank-reveal-backdrop').click({ position: { x: 100, y: 5 } })
    await importSheet(page).waitFor({ state: 'detached' })
    server.pro()
    await page.reload()
    await page.locator('.toast').filter({ hasText: 'Added 33 wines to your cellar.' }).waitFor({ timeout: 15_000 })
    assert.deepEqual([server.imported(), server.imported('Other Wine'), await heldNames(page)], [[30, 30], [8, 8], []])
  })

  // Nothing fits and nothing can be kept: "Keep for later" doesn't say it kept them.
  await withImport({}, async (page) => {
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('held-back-wines')) throw new DOMException('full', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    })
    await pickImport(page)
    await inSheet(page, 'Keep for later').click()
    await importSheet(page).getByText(/This phone has no room to keep the rest for later/).waitFor()
    assert.equal(await inSheet(page, 'Keep for later').isDisabled(), true)
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, 'Added 30 wines')
  })

  // Ask to Buy: held while it waits, whatever is tapped, and in once it is approved.
  await withImport({}, async (page, server) => {
    await pickImport(page)
    await goProFromImport(page)
    await answerStore(page, PENDING)
    await proSheetOf(page).getByText(PENDING).waitFor()
    await closePro(page)
    assert.deepEqual([server.batches, (await heldNames(page)).length], [0, 30])
    await inSheet(page, 'Choose a different file').click()
    assert.equal((await heldNames(page)).length, 30, 'a payment that waits keeps them')
    await importSheet(page).getByRole('button', { name: 'Cancel' }).click()
    await importSheet(page).waitFor({ state: 'detached' })
    let approved = false
    await page.exposeFunction('harnessReconcile', () => {
      if (approved) server.pro()
      return approved ? 'confirmed' : 'inactive'
    })
    await page.reload()
    await page.locator('.wine-card').first().waitFor()
    await later(1500)
    assert.deepEqual([server.batches, (await heldNames(page)).length], [0, 30], 'opened before it was approved')
    approved = true
    await page.reload()
    await page.locator('.toast').filter({ hasText: 'Added 30 wines to your cellar.' }).waitFor({ timeout: 15_000 })
    assert.deepEqual([server.imported(), server.total(), await heldNames(page)], [[30, 30], 50, []])
  })
}
