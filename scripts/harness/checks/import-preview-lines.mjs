import assert from 'node:assert/strict'
import { withApp } from '../check-helpers.mjs'

export const name = 'import: the preview says how ratings were read and what was left out or blank, and still fits; a file with numbers of an unknown kind asks, with its buttons in reach (#879)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))
// Every type is read, so nothing is said of them (#998): import-what-isnt-known has those lines.
const FILE = [
  'Wine name,Rating,Price,Notes,Type',
  'Hill Block,4.5,24.50,this is shit,Red',
  'Creek Bend,4,1.200,,White',
  'Stone Row,3.5,2 x $20,,Rotwein',
  'Low Gate,A-,,',
  'Far Field,45,,',
  'Long Barn,3/4/2026,,',
  'Old Mill,,,',
].join('\n')
const LINES = [
  'Ratings read as out of 5.',
  "Left out: 1 wine without your rating, a note with words we don't allow, 3 wines with a rating we couldn't read, such as “A-”.",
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
      // Nobody taps Import without the warnings on screen, at any text size.
      const warnings = [...await sheet.locator('.import-skipped').all(), ...await sheet.locator('.rank-reveal-lead').all()]
      assert.equal(warnings.length, account === 'free' ? 4 : 3, at)
      for (const line of warnings) assert.ok(await onScreen(line), `${at}: "${await line.innerText()}" needs scrolling`)
      // And so is the best-rated wine with its score, whatever else there is to say (#955).
      const best = sheet.locator('.import-top li').first()
      for (const part of ['.import-top-name', '.import-top-score']) assert.ok(await onScreen(best.locator(part)), `${at}: the best-rated wine needs scrolling`)
      const [bestEnd, footerTop] = await sheet.evaluate((element) => [
        element.querySelector('.import-top-name').getBoundingClientRect().bottom,
        element.querySelector('.rank-reveal-footer').getBoundingClientRect().top,
      ])
      assert.ok(footerTop - bestEnd >= 0, `${at}: the best-rated wine is cut off`)
      const last = sheet.locator('.import-top li').last()
      await last.evaluate((element) => element.scrollIntoView({ block: 'end' }))
      assert.ok(await onScreen(last), `${at}: the last wine can't be reached`)

      // One price, and nothing else to say about it.
      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Wine name,Rating,Price,Type\nHill Block,18/20,1.200,Red')
      await sheet.getByText('1 wine from your spreadsheet').waitFor()
      assert.deepEqual(await sheet.locator('.import-skipped').allInnerTexts(), ["1 price we couldn't read is blank."], at)

      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Wine,Body\nHill Block,3\nCreek Bend,12')
      await sheet.getByText('Which columns are which?').waitFor()
      assert.deepEqual(await sheet.locator('select').evaluateAll((all) => all.map((one) => one.selectedOptions[0].text)), ['Wine', "They aren't in this file"], at)
      const lead = sheet.locator('.rank-reveal-lead')
      assert.equal(await lead.innerText(), "We didn't find a ratings column. If your ratings are in this file, pick their column.", at)
      assert.ok(await onScreen(lead), `${at}: the guess isn't on screen`)
      const reachable = async (what) => {
        for (const name of ['Continue', 'Choose a different file']) {
          const button = sheet.getByRole('button', { name })
          assert.ok(await onScreen(button), `${at}: ${name} isn't on screen ${what}`)
        }
      }
      await page.waitForTimeout(100)
      await reachable('on opening')
      await shot('columns')
      const examples = sheet.locator('.import-column-examples').last()
      await examples.evaluate((element) => element.scrollIntoView({ block: 'end' }))
      assert.ok(await onScreen(examples), `${at}: the end of the columns can't be reached`)
      await sheet.locator('select').last().selectOption({ label: 'Wine' })
      await sheet.getByRole('alert').filter({ hasText: 'Pick two different columns.' }).waitFor()
      await reachable('with two columns the same')

      // Without titles, both are guesses.
      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Hill Block,92 points\nCreek Bend,88')
      await lead.filter({ hasText: "so both columns are our guess. Check that they're right." }).waitFor()

      // A column nobody can read: the long error leaves the buttons where they are.
      await sheet.getByRole('button', { name: 'Choose a different file' }).click()
      await pick('Wine,Body,Verdict\nHill Block,3,A-\nCreek Bend,12,B+')
      await sheet.getByText('Which columns are which?').waitFor()
      await sheet.locator('select').last().selectOption({ label: 'Verdict' })
      await sheet.getByRole('button', { name: 'Continue' }).click()
      const error = sheet.getByRole('alert').filter({ hasText: "We couldn't read the ratings in that file" })
      await error.waitFor()
      assert.ok(await onScreen(error), `${at}: the error isn't on screen`)
      // With the column to change beside it, no scrolling needed.
      const rating = sheet.locator('select').last()
      assert.ok(await onScreen(rating), `${at}: "Your rating" isn't on screen with the error`)
      assert.ok(await onScreen(sheet.getByText('Your rating', { exact: true })), `${at}: the label "Your rating" isn't on screen with the error`)
      await reachable('with the error')
      await shot('columns-error')
      await rating.selectOption({ label: 'Body' })
      await error.waitFor({ state: 'detached' })

      // A first row that could be a wine or the titles: asked, and nothing goes on until it is answered.
      for (const [answer, wines] of [['Column titles', 3], ['A wine', 4]]) {
        await sheet.getByRole('button', { name: 'Choose a different file' }).click()
        await pick('Drink,10 pt\nHill Block,4\nCreek Bend,3\nStone Row,5')
        const firstRow = sheet.getByLabel('First row')
        await firstRow.waitFor()
        await page.waitForTimeout(100)
        await shot('columns-first-row')
        assert.equal(await sheet.getByRole('button', { name: 'Continue' }).isDisabled(), true, at)
        assert.ok(await onScreen(firstRow), `${at}: "First row" isn't on screen, and Continue waits for it`)
        await firstRow.selectOption({ label: answer })
        await reachable('with the first row asked')
        await sheet.getByRole('button', { name: 'Continue' }).click()
        await sheet.getByText(`${wines} wines from your spreadsheet`).waitFor()
      }
    })))
  }
}
