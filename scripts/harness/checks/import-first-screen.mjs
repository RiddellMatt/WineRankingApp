import assert from 'node:assert/strict'
import { assertClearOfTabBar, showToast } from '../index.mjs'
import { WAYS_IN, tap, withApp } from '../check-helpers.mjs'

export const name = 'import: both empty cellars and Settings say spreadsheets work, and the sheet shows its fields, its errors and a Choose file you can always tap (#869)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 135, 150].map((textScale) => ({ size, theme, textScale }))))
const LINK = 'Import your wines\nFrom a spreadsheet, Vivino or CellarTracker'
const FIRST_SCREEN = [
  'Import your wines',
  'Use your own spreadsheet, or your export from Vivino or CellarTracker.',
  'Each wine needs',
  'Wine name and Rating (out of 5, 10 or 100)',
  'Also read, if you have them',
  'Producer, Vintage, Type, Grape, Region, Country, Date tasted, Place, Notes, Price',
  'In your own spreadsheet, use these as column titles. Wines without a rating are left out. Scores out of 20 work when written like 18/20.',
  'How do I get my file?',
  'Choose file',
  'Cancel',
]
const NUMBERS = "That's a Numbers file. In Numbers, choose File → Export To → Excel or CSV, then pick the new file."
const ERRORS = [
  [{ name: 'wines.csv', content: ' ' }, 'That file is empty.'],
  [{ name: 'wines.csv', content: '[{"id":1}]' }, "That file isn't a CSV export. Save it as CSV and try again."],
  [{ name: 'wines.csv', content: 'Wine,Rating\nA,\nB,' }, 'There were no rated wines in that file.'],
  [{ name: 'wines.csv', content: 'Wine,Rating\nA,A-\nB,B+' }, "We couldn't read the ratings in that file, such as “A-”. Use numbers out of 5, 10 or 100, or write scores out of 20 like 18/20."],
  [{ name: 'wines.csv', content: Buffer.alloc(20 * 1024 * 1024 + 1) }, 'That file is too big. Exports are usually well under 20 MB.'],
  [{ name: 'wines.numbers', content: 'x' }, NUMBERS],
]

/** On screen whole, and what a finger in its middle and near each end would hit. */
const reachable = (locator) => locator.evaluate((element) => {
  const { left, right, top, bottom, width, height } = element.getBoundingClientRect()
  return top >= 0 && bottom <= innerHeight && [0.1, 0.5, 0.9].every((x) => [0.15, 0.5, 0.85].every((y) => element.contains(document.elementFromPoint(left + width * x, top + height * y)))) && right <= innerWidth
})
/** Text that is cut off, or spills out sideways, anywhere inside. */
const cut = (locator) => locator.evaluate((root) => [root, ...root.querySelectorAll('*')].filter((element) => element.clientWidth > 0 && element.innerText && element.scrollWidth > element.clientWidth + 1).map((element) => element.className || element.tagName))
/** The first screen's texts, whichever way the lines wrap. */
const words = async (locator) => (await locator.innerText()).split('\n').map((line) => line.trim()).filter(Boolean)

export const check = async () => {
  const results = await Promise.allSettled(LOOKS.map(async (look) => {
    const at = Object.values(look).join(' ')
    const shot = (page, what) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/import-${what}-${at.replaceAll(' ', '-')}.png` })
    const sheet = (page) => page.locator('.import-sheet')
    const choose = (page) => sheet(page).getByRole('button', { name: 'Choose file' })
    const cancel = (page) => sheet(page).getByRole('button', { name: 'Cancel' }).click()

    // Both empty cellars, one line of the link tapped in each.
    await withApp({ account: 'signed-out', tabBar: 'ios', ...look }, async (page) => {
      await tap(page, WAYS_IN[2])
      for (const [where, line] of [['example', 1], ['empty', 0]]) {
        const link = page.locator('.cellar-import-link')
        await link.waitFor()
        await link.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        assert.equal(await link.innerText(), LINK, `${at}: ${where}`)
        assert.ok((await link.boundingBox()).height >= 44, `${at}: ${where} link under 44px`)
        assert.deepEqual(await cut(link), [], `${at}: ${where} link cut off`)
        await assertClearOfTabBar(link)
        await shot(page, where)
        await link.locator('span').nth(line).click()
        await sheet(page).waitFor()
        await cancel(page)
        await sheet(page).waitFor({ state: 'detached' })
        if (where === 'example') await tap(page, 'Remove example')
      }
    })

    await withApp({ account: 'free', tabBar: 'ios', ...look }, async (page) => {
      await showToast(page)
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'More' }).click()
      const row = page.locator('.settings-menu-row', { hasText: 'Import your wines' })
      await row.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      assert.equal(await row.innerText(), 'Import your wines\nSpreadsheet, Vivino or CellarTracker', at)
      assert.deepEqual(await cut(row), [], `${at}: the Settings row is cut off`)
      const next = await row.evaluate((element) => element.closest('li').nextElementSibling.innerText)
      assert.match(next, /^Restore a backup\nRestore from a backup file/, at)
      await shot(page, 'settings')

      // With the toast up.
      await row.evaluate((element) => element.click())
      await choose(page).waitFor()
      await page.waitForTimeout(400)
      assert.equal(await page.locator('.toast').count(), 1, `${at}: the toast went`)
      assert.ok(await reachable(choose(page)), `${at}: the toast is over Choose file`)
      await shot(page, 'toast')
      await page.locator('.toast button').last().click()
      await page.locator('.toast').waitFor({ state: 'detached' })

      // On its own.
      assert.deepEqual(await words(sheet(page)), FIRST_SCREEN, at)
      assert.deepEqual(await cut(sheet(page)), [], `${at}: the sheet is cut off`)
      assert.ok(await reachable(choose(page)), `${at}: Choose file isn't on screen`)
      const body = sheet(page).locator('.rank-reveal-body')
      if (look.textScale === 100) assert.ok(await body.evaluate((element) => element.scrollHeight <= element.clientHeight + 1), `${at}: the first screen needs scrolling`)
      // A fade says there is more, only while there is.
      const fades = () => sheet(page).locator('.rank-reveal-footer.has-more-above').count()
      const more = () => body.evaluate((element) => (element.scrollTop + element.clientHeight < element.scrollHeight - 1 ? 1 : 0))
      assert.equal(await fades(), await more(), `${at}: the fade`)
      await shot(page, 'sheet')
      const help = sheet(page).locator('summary')
      await help.scrollIntoViewIfNeeded()
      assert.ok(await reachable(help), `${at}: the help can't be reached`)
      await help.click()
      await page.waitForTimeout(100)
      assert.equal(await fades(), await more(), `${at}: the fade with the help open`)
      const last = sheet(page).locator('.import-help li').last()
      assert.match(await last.innerText(), /^CellarTracker:/, at)
      await last.evaluate((element) => element.scrollIntoView({ block: 'end' }))
      assert.ok(await reachable(last), `${at}: the end of the help can't be reached`)
      assert.ok(await reachable(choose(page)), `${at}: the open help pushed Choose file away`)
      await shot(page, 'help')

      // Every file error, with the text above still scrolled down.
      const error = sheet(page).getByRole('alert')
      const pick = ({ name, content }) => sheet(page).locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(content) })
      for (const [file, message] of ERRORS) {
        await pick(file)
        await error.filter({ hasText: message }).waitFor()
        assert.ok(await reachable(error), `${at}: "${message}" isn't on screen`)
        assert.ok(await reachable(choose(page)), `${at}: "${message}" pushed Choose file away`)
      }
      await shot(page, 'error')

      // Offline, with the longest error and without.
      await page.context().setOffline(true)
      await page.locator('.offline-banner').waitFor()
      await page.waitForTimeout(400)
      await shot(page, 'offline-error')
      assert.ok(await reachable(error), `${at}: offline, the error isn't on screen`)
      assert.ok(await reachable(choose(page)), `${at}: offline with an error, Choose file can't be tapped`)
      await cancel(page)
      await sheet(page).waitFor({ state: 'detached' })
      await row.evaluate((element) => element.click())
      await choose(page).waitFor()
      await page.waitForTimeout(400)
      await shot(page, 'offline')
      assert.ok(await reachable(choose(page)), `${at}: the offline banner is over Choose file`)

      // Reading disables the button until the file has been read.
      await page.evaluate(() => {
        const read = File.prototype.arrayBuffer
        File.prototype.arrayBuffer = function () {
          return new Promise((resolve) => { window.finishReading = () => resolve(read.call(this)) })
        }
      })
      await pick({ name: 'wines.csv', content: 'Wine name,Rating\nHill Block,4' })
      const reading = sheet(page).getByRole('button', { name: 'Reading…' })
      await reading.waitFor()
      assert.ok(await reading.isDisabled(), at)
      await page.evaluate(() => window.finishReading())
      await sheet(page).getByText('1 wine from your spreadsheet').waitFor()
      await shot(page, 'preview')
    })
  }))
  const failed = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message)
  assert.equal(failed.length, 0, `${failed.length} of ${LOOKS.length} looks failed:\n${failed.join('\n')}`)
}
