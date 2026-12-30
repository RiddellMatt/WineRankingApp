import assert from 'node:assert/strict'
import { withApp } from '../check-helpers.mjs'

export const name = 'import: the preview says how ratings were read and what was left out or blank, and still fits; a file with a quantity asks (#879)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))
const FILE = [
  'Wine name,Rating,Price,Notes',
  'Hill Block,4.5,24.50,this is shit',
  'Creek Bend,4,1.200,',
  'Stone Row,3.5,2 x $20,',
  'Low Gate,A-,,',
  'Far Field,45,,',
  'Long Barn,3/4/2026,,',
  'Old Mill,,,',
].join('\n')
const LINES = [
  'Ratings read as out of 5.',
  "Left out: 1 wine without your rating, a note with words we don't allow, 3 with a rating we couldn't read, such as “A-”.",
  "2 prices we couldn't read are blank.",
]

export const check = async () => {
  for (const account of ['free', 'pro']) {
    await Promise.all(LOOKS.map((look) => withApp({ account, tabBar: 'ios', ...look }, async (page) => {
      const at = [account, ...Object.values(look)].join(' ')
      const shot = (what) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/import-${what}-${at.replaceAll(' ', '-')}.png` })
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'More' }).click()
      await page.locator('.settings-menu-row', { hasText: 'Import your wines' }).evaluate((element) => element.click())
      const sheet = page.locator('.import-sheet')
      const pick = (content) => sheet.locator('input[type=file]').setInputFiles({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(content) })

      await pick(FILE)
      await sheet.getByText('3 wines from your spreadsheet').waitFor()
      assert.deepEqual(await sheet.locator('.import-skipped').allInnerTexts(), LINES, at)
      await shot('lines')
      // Nothing is wider than the sheet, and at the usual text size nothing needs scrolling.
      const body = sheet.locator('.rank-reveal-body')
      const [wide, tall] = await body.evaluate((element) => [element.scrollWidth - element.clientWidth, element.scrollHeight - element.clientHeight])
      assert.ok(wide <= 1, `${at}: the text is ${wide}px too wide`)
      if (look.textScale === 100) assert.ok(tall <= 1, `${at}: the preview needs ${tall}px of scrolling`)
      // The buttons are on screen without scrolling at every size, and the last line can be scrolled to.
      const onScreen = (locator) => locator.evaluate((element) => {
        const { left, top, bottom, width } = element.getBoundingClientRect()
        return [top + 2, bottom - 2].every((y) => element.contains(document.elementFromPoint(left + width / 2, y)))
      })
      const main = sheet.getByRole('button', { name: account === 'pro' ? 'Import 3 wines' : 'Go Pro, import all' })
      for (const button of [main, sheet.getByRole('button', { name: 'Choose a different file' })]) {
        assert.ok(await onScreen(button), `${at}: a button isn't on screen`)
      }
      const last = sheet.locator('.import-skipped').last()
      await last.evaluate((element) => element.scrollIntoView({ block: 'end' }))
      assert.ok(await onScreen(last), `${at}: the last line can't be reached`)

      // One price, and nothing else to say about it.
      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Wine name,Rating,Price\nHill Block,18/20,1.200')
      await sheet.getByText('1 wine from your spreadsheet').waitFor()
      assert.deepEqual(await sheet.locator('.import-skipped').allInnerTexts(), ["1 price we couldn't read is blank."], at)

      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Wine,Quantity\nHill Block,3\nCreek Bend,12')
      await sheet.getByText('Which columns are which?').waitFor()
      assert.deepEqual(await sheet.locator('select').evaluateAll((all) => all.map((one) => one.selectedOptions[0].text)), ['Wine', 'Quantity'], at)
      await shot('columns')
    })))
  }
}
