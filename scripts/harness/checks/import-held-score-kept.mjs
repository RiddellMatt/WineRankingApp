import assert from 'node:assert/strict'
import { expireSession } from '../index.mjs'
import { buyPro, closePro, goProFromImport, heldNames, importSheet, importTitle, later, outbox, pickImport, withImport } from '../check-helpers.mjs'

export const name = 'import: a score that waits for Pro is never lost to a file without ratings, before or after the wine is in the cellar (#939)'

const csv = (...lines) => ({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
const RATED = csv('Wine,Producer,Rating,Date tasted,Notes', 'Harness One,House,9,2026-03-04,first', 'Harness Two,House,8,2026-03-05,second', 'Harness Three,House,7,2026-03-06,third')
const BARE = csv('Wine,Producer', 'Harness One,House', 'Harness Two,House')
const said = (server) => server.rows('Harness').map((row) => [row.name, Number(row.rating), row.tried_on, row.notes]).sort()
const ALL = [['Harness One', 9, '2026-03-04', 'first'], ['Harness Three', 7, '2026-03-06', 'third'], ['Harness Two', 8, '2026-03-05', 'second']]
const button = (page, label) => importSheet(page).getByRole('button', { name: label, exact: true })

/** Holds all three with "Go Pro, import all", closes the Pro sheet and starts the app again. */
async function holdThree(page) {
  await pickImport(page, RATED)
  await goProFromImport(page)
  await closePro(page)
  assert.equal((await heldNames(page)).length, 3)
  await page.reload()
  await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
}

export const check = async () => {
  // Room for two: the unrated file takes them, and the waiting ones go in in their place.
  await withImport({ server: { cellar: 18 } }, async (page, server) => {
    await holdThree(page)
    await pickImport(page, BARE)
    // True about the ones that wait: they have a score.
    assert.deepEqual(await importSheet(page).locator('.rank-reveal-lead').allInnerTexts(), ['These 2 are waiting for Pro with your scores, which go in with them.', "We didn't find a ratings column. Pick the column"])
    await button(page, 'Import 2 wines').click()
    await importTitle(page, 'Added 2 wines')
    assert.doesNotMatch(await importSheet(page).locator('.rank-reveal-lead').innerText(), /rated yet/)
    assert.deepEqual(said(server), [ALL[0], ALL[2]])
    assert.deepEqual(await heldNames(page), ['Harness Three'])
    // The same file again changes nothing.
    await button(page, 'See my cellar').click()
    await importSheet(page).waitFor({ state: 'detached' })
    await pickImport(page, BARE)
    await importTitle(page, 'Nothing new in your spreadsheet')
    assert.deepEqual([said(server), await heldNames(page)], [[ALL[0], ALL[2]], ['Harness Three']])
    // Then Pro: the one still waiting comes in as it was.
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(csv('Wine,Producer', 'Harness Four,House'))
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, 'Added 2 wines')
    assert.match(await importSheet(page).locator('.rank-reveal-lead').innerText(), / 1 wine isn't rated yet\. Open it and tap Rate it\.$/)
    assert.deepEqual(said(server).filter(([wine]) => wine !== 'Harness Four'), ALL)
  })

  // The other way round: held without ratings, then the rated file. The scores wait, and arrive once.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await pickImport(page, BARE)
    await goProFromImport(page)
    await closePro(page)
    await page.reload()
    await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
    await pickImport(page, RATED)
    await goProFromImport(page)
    assert.equal((await heldNames(page)).length, 3)
    await buyPro(page)
    await importTitle(page, 'Added 3 wines')
    assert.deepEqual([said(server), await heldNames(page)], [ALL, []])
  })

  // Already in the cellar unrated, from another phone: after buying Pro the score goes onto that wine, once.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await holdThree(page)
    const [{ id }] = server.rows('')
    server.edit(id, { name: 'Harness One', winery: 'House', vintage: null, rating: 0, rating_enjoyment: 0, notes: '', tried_on: null, status: 'tried' })
    await page.reload()
    await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
    await pickImport(page, RATED)
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, 'Added 2 wines')
    assert.equal(await importSheet(page).locator('.rank-reveal-lead').innerText(), 'They are in your cellar now. Your score was added to 1 wine that was already there. Taste details are filled in from each grape. You can fine-tune any of them.')
    await later(1500)
    assert.deepEqual(said(server), ALL)
    assert.equal(server.rows('Harness One')[0].id, id)
    assert.deepEqual(await heldNames(page), [])
  })

  // One of the file's wines waits with a score and one doesn't: both are said, and so is the switch.
  await withImport({ server: { cellar: 18 } }, async (page) => {
    await holdThree(page)
    await pickImport(page, csv('Wine,Producer', 'Harness One,House', 'Harness Nine,House'))
    assert.equal(await importSheet(page).locator('.rank-reveal-lead').first().innerText(),
      "1 of these is waiting for Pro with your score, which goes in with it. The other one doesn't have your rating, and goes in as a wine you've had, not rated yet.")
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(csv('Wine,Producer,Rating', 'Harness One,House,', 'Harness Nine,House,', 'Harness Ten,House,5'))
    assert.equal(await importSheet(page).locator('#import-unrated-detail').innerText(), "1 is waiting for Pro with your score. The other goes in as a wine you've had, not rated yet.")
  })

  // Another phone adds all three unrated while the Pro sheet is open: only scores are added, and it says so (#939).
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await pickImport(page, RATED)
    await goProFromImport(page)
    server.rows('').slice(0, 3).forEach(({ id }, n) =>
      server.edit(id, { name: `Harness ${['One', 'Two', 'Three'][n]}`, winery: 'House', vintage: null, rating: 0, rating_enjoyment: 0, notes: '', tried_on: null, status: 'tried' }))
    await buyPro(page)
    await importTitle(page, 'Scores added')
    assert.equal(await importSheet(page).locator('.rank-reveal-lead').innerText(), 'Your scores are on 3 wines that were already in your cellar.')
    await later(1500)
    assert.deepEqual([said(server), server.total()], [ALL, 20])
  })

  // Offline with the phone's storage full, the queue can't be written: the score keeps waiting and nothing is said to be added (#1024).
  await withImport({ server: { cellar: 18 } }, async (page, server) => {
    await holdThree(page)
    // Opened without signal, with a session that ran out: the account's changes wait on the phone.
    await expireSession(page)
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      window.freeRoom = () => { Storage.prototype.setItem = set }
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('cellar-outbox')) throw new DOMException('full', 'QuotaExceededError')
        set.call(this, key, value)
      }
    })
    await pickImport(page, BARE)
    await button(page, 'Import 2 wines').click()
    await importSheet(page).getByText('Could not import your wines: This phone has no room to keep them.', { exact: true }).waitFor({ timeout: 10_000 })
    assert.equal(await importSheet(page).getByRole('heading', { name: /^Added/ }).count(), 0)
    assert.deepEqual([await heldNames(page), await outbox(page)], [['Harness One', 'Harness Two', 'Harness Three'], []])
    // Room again: the same button takes them in, and signal sends them, once.
    await page.evaluate(() => window.freeRoom())
    await button(page, 'Import 2 wines').click()
    await importTitle(page, 'Added 2 wines')
    assert.deepEqual([await heldNames(page), await outbox(page)], [['Harness Three'], ['upsert Harness One', 'upsert Harness Two']])
    await page.context().setOffline(false)
    for (let i = 0; i < 100 && (await outbox(page)).length > 0; i++) await later(100)
    await later(1500)
    assert.deepEqual([said(server), server.total()], [[ALL[0], ALL[2]], 20])
  })
}
