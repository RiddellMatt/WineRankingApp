import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { shareFile, sharedCopies } from '../index.mjs'
import { importFile, importSheet, importTitle, later, pickImport, shownCellar, tap, withApp, withImport } from '../check-helpers.mjs'

export const name = 'a file shared from another app opens the import at its preview, closed or open, once, and its copy is deleted (#940)'

const csv = importFile(3).buffer
const zip = Buffer.from(zipSync({ 'vivino/full_wine_list.csv': new Uint8Array(csv) }))
const words = (page) => importSheet(page).innerText()
const opened = (page) => page.evaluate(() => window.harnessEvents.filter(({ name }) => name === 'history_import_opened').map(({ props }) => props.source))
const cancel = async (page) => {
  await tap(page, 'Cancel')
  await importSheet(page).waitFor({ state: 'detached' })
}

/** Nothing opens within a second. */
async function opensNothing(page, where) {
  await later(1000)
  assert.equal(await importSheet(page).count(), 0, where)
}

export const check = async () => {
  await withApp({ account: 'pro', phone: 'ios', events: true }, async (page) => {
    const logged = []
    page.on('console', (message) => logged.push(message.text()))
    const cellar = await shownCellar(page)

    // As a picked file shows it, to compare.
    await pickImport(page, importFile(3))
    const picked = await words(page)
    await tap(page, 'Choose a different file')
    await cancel(page)

    // Open on a tab, a name with everything in it that could be taken for a link.
    await shareFile(page, { name: 'Élan & co #1 ?code=abc&ref=FRIEND99.csv', buffer: csv })
    await importTitle(page, '3 wines from your spreadsheet')
    assert.equal(await words(page), picked)
    assert.deepEqual(await sharedCopies(page), [])
    assert.equal(await page.evaluate(() => localStorage.getItem('decanti.referral-code')), null)
    await tap(page, 'Choose a different file')
    await cancel(page)
    await opensNothing(page, 'again by itself')
    await page.locator('.tabs-dock button').first().click()
    assert.deepEqual(await shownCellar(page), cellar, 'added without a yes')

    // The same file again is a new one. A zip, as Vivino sends it.
    await shareFile(page, { name: 'vivino.zip', buffer: zip })
    await importTitle(page, '3 wines from your spreadsheet')
    await tap(page, 'Choose a different file')
    await cancel(page)
    await shareFile(page, { name: 'vivino.zip', buffer: zip })
    await importTitle(page, '3 wines from your spreadsheet')
    assert.deepEqual(await opened(page), ['settings', 'shared_file', 'shared_file', 'shared_file'])
    const sent = JSON.stringify(await page.evaluate(() => window.harnessEvents)) + logged.join('\n')
    assert.doesNotMatch(sent, /vivino\.zip|lan & co|FRIEND99|Inbox/, 'the name or the address left the app')

    // Column choice, and the import's own messages.
    await tap(page, 'Choose a different file')
    await cancel(page)
    for (const [file, message] of [
      [{ name: 'a.csv', buffer: ' ' }, 'That file is empty.'],
      [{ name: 'photos.zip', buffer: Buffer.from(zipSync({ 'photo.jpg': strToU8('x') })) }, "That file isn't a CSV export."],
      [{ name: 'n.zip', buffer: Buffer.from(zipSync({ 'Index/Document.iwa': strToU8('x') })) }, "That's a Numbers file."],
      [{ name: 'big.csv', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) }, 'That file is too big. Exports are usually well under 20 MB.'],
    ]) {
      await shareFile(page, file)
      await importSheet(page).getByRole('alert').filter({ hasText: message }).waitFor()
      assert.deepEqual(await sharedCopies(page), [], file.name)
      await cancel(page)
    }
    await shareFile(page, { name: 'gone.csv' }, { gone: true })
    await importSheet(page).getByRole('alert').filter({ hasText: "We couldn't open that file. Share it again, or pick it with Choose file." }).waitFor()
    await cancel(page)
    await shareFile(page, { name: 'b.csv', buffer: 'one,two\nHill Block,x\nGrand Pré,y\n' })
    await importTitle(page, 'Which columns are which?')
  })

  // Closed: both ways Capacitor tells of it, and one import. Free: the limits are those of a picked file.
  await withImport({ events: true }, async (page) => {
    await shareFile(page, importFile(30), { cold: true })
    await importTitle(page, '30 wines from your spreadsheet')
    await importSheet(page).getByRole('button', { name: 'Go Pro, import all' }).waitFor()
    assert.deepEqual(await sharedCopies(page), [])
    await tap(page, 'Choose a different file')
    await cancel(page)
    await opensNothing(page, 'a cold start opened it twice')
    assert.deepEqual(await opened(page), ['shared_file'])
  })

  // The preview waits for the cellar, so a wine that is in it already isn't new.
  await withImport({}, async (page, server) => {
    server.add(1)
    const answer = Promise.withResolvers()
    server.before = () => answer.promise
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('decanti.cellar')).forEach((key) => localStorage.removeItem(key)))
    await shareFile(page, importFile(3), { cold: true })
    await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
    await opensNothing(page, 'before the cellar was there')
    answer.resolve()
    await importTitle(page, '2 wines from your spreadsheet')
  })

  // No connection, a cellar saved on the phone: as with a picked file, a wine it has already isn't new.
  await withImport({}, async (page, server) => {
    server.add(1)
    await page.reload()
    await page.locator('.wine-list .wine-name', { hasText: 'Import Wine 1' }).first().waitFor()
    await page.waitForLoadState('networkidle')
    await page.context().setOffline(true)
    await page.locator('.offline-banner').waitFor()
    await shareFile(page, importFile(3))
    await importTitle(page, '2 wines from your spreadsheet')
  })

  // What an earlier launch left is cleared, and the file this launch is for still opens.
  await withApp({ account: 'pro', phone: 'ios' }, async (page) => {
    await page.addInitScript(() => {
      const inbox = 'file:///var/mobile/Containers/Data/Application/A1/Documents/Inbox/'
      window.harnessPhone.files = { [`${inbox}old.csv`]: btoa('x'), [`${inbox}old%202.zip`]: btoa('y') }
    })
    await page.reload()
    await page.waitForFunction(() => Object.keys(window.harnessPhone.files).length === 0)
    await opensNothing(page, 'a leftover')
  })
}
