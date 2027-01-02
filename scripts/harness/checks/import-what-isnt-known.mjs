import assert from 'node:assert/strict'
import { importSheet, importTitle, looks, pickImport, withImport } from '../check-helpers.mjs'

export const name = 'import: says which wines are saved as Red for want of a type and that bottle counts stay out, with everything in reach, and both ways on from letter grades work, offline too (#998)'

const csv = (...lines) => ({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
const MIXED = csv(
  'Wine,Rating,Quantity',
  'Chateau Margaux,5,0', 'Minuty Prestige,4.5,2', 'Veuve Clicquot Yellow Label,4,1', 'Dog Point Sauvignon Blanc,4,',
  'Kim Crawford,,3', 'Miraval,,', 'Dom Perignon,,1',
)
const COUNTS = "Bottle counts aren't imported."
const GRADES = csv('Wine,My grade', 'Harness Hill,A-', 'Harness Creek,B+')
const FIX = "We couldn't read the ratings in that file, such as “A-”. Use numbers out of 5, 10 or 100, or write scores out of 20 like 18/20."

const button = (page, label) => importSheet(page).getByRole('button', { name: label, exact: true })
const lines = (page) => importSheet(page).locator('.import-skipped').allInnerTexts()
const onScreen = (locator) => locator.evaluate((element) => {
  const { left, top, bottom, width } = element.getBoundingClientRect()
  return [top + 2, bottom - 2].every((y) => element.contains(document.elementFromPoint(left + width / 2, y)))
})
async function reachable(locator, what) {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'end' }))
  assert.ok(await onScreen(locator), `${what} can't be reached`)
}

async function looksRight(look) {
  const at = Object.values(look).join(' ')
  const shot = (page, what) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/types-${what}-${at.replaceAll(' ', '-')}.png` })
  await withImport({ server: { account: 'pro' }, tabBar: 'ios', ...look }, async (page) => {
    await pickImport(page, MIXED)
    await importTitle(page, '4 wines from your spreadsheet')
    const said = '2 wines of unknown type will be saved as Red: Minuty Prestige and Veuve Clicquot Yellow Label. After importing, open one and tap Edit.'
    assert.deepEqual((await lines(page)).slice(-2), [said, COUNTS], at)
    assert.ok(await onScreen(importSheet(page).locator('.import-top li').first()), `${at}: the best-rated wine needs scrolling`)
    await shot(page, 'top')
    const row = importSheet(page).locator('.import-unrated')
    for (const line of (await importSheet(page).locator('.import-skipped').all()).slice(-2)) await reachable(line, `${at}: "${await line.innerText()}"`)
    await reachable(row, `${at}: the switch`)
    await shot(page, 'off')
    await row.click()
    await importTitle(page, '7 wines from your spreadsheet')
    assert.deepEqual((await lines(page)).slice(-2), [
      '5 wines of unknown type will be saved as Red: Minuty Prestige, Veuve Clicquot Yellow Label, Kim Crawford and 2 more. After importing, open one and tap Edit.',
      COUNTS,
    ], at)
    assert.ok(await onScreen(row), `${at}: the switch left the screen when it was tapped`)
    assert.ok(await onScreen(button(page, 'Import 7 wines')), `${at}: Import isn't on screen`)
    const body = importSheet(page).locator('.rank-reveal-body')
    assert.ok(await body.evaluate((element) => element.scrollWidth - element.clientWidth) <= 1, `${at}: the text is too wide`)
    await shot(page, 'on')

    // Nothing but names: the line is read whole without scrolling, also at large text.
    await button(page, 'Choose a different file').click()
    await pickImport(page, csv('Wine', 'Kim Crawford', 'Cloudy Bay', 'Santa Margherita', 'Miraval', 'Dom Perignon', 'Moet Imperial', 'Minuty', 'Oyster Bay', 'Hill Block'))
    assert.deepEqual(await lines(page), ['9 wines of unknown type will be saved as Red: Kim Crawford, Cloudy Bay, Santa Margherita and 6 more. After importing, open one and tap Edit.'], at)
    assert.ok(await onScreen(importSheet(page).locator('.import-skipped')), `${at}: the line is cut off`)
    await shot(page, 'names-only')
    await reachable(importSheet(page).locator('.import-top li').last(), `${at}: the names`)

    // Letter grades, on the first screen: empty the column.
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(GRADES)
    const error = importSheet(page).getByRole('alert')
    await error.waitFor()
    assert.equal(await error.innerText(), `${FIX} Or empty that column to add the wines without ratings, then rate them in Decanti.`, at)
    for (const what of [error, button(page, 'Choose file'), button(page, 'Cancel')]) assert.ok(await onScreen(what), `${at}: ${await what.innerText()} isn't on screen`)
    await shot(page, 'grades-first')
    await pickImport(page, csv('Wine,My grade', 'Harness Hill,', 'Harness Creek,'))
    await importTitle(page, '2 wines from your spreadsheet')
    assert.equal(await button(page, 'Import 2 wines').count(), 1, at)

    // And on the step that asks for the columns: pick that there is none.
    await button(page, 'Choose a different file').click()
    await pickImport(page, csv('Wine,Body,Verdict', 'Harness Hill,3,A-', 'Harness Creek,12,B+'))
    const rating = importSheet(page).locator('select').last()
    await rating.selectOption({ label: 'Verdict' })
    await button(page, 'Continue').click()
    await error.waitFor()
    assert.equal(await error.innerText(), `${FIX} Or pick “They aren't in this file” to add them without ratings.`, at)
    for (const what of [error, rating, button(page, 'Continue')]) assert.ok(await onScreen(what), `${at}: something isn't on screen with the error`)
    await shot(page, 'grades-columns')
    await rating.selectOption({ label: "They aren't in this file" })
    await button(page, 'Continue').click()
    await importTitle(page, '2 wines from your spreadsheet')
    assert.equal(await button(page, 'Import 2 wines').count(), 1, at)
  })
}

export const check = async () => {
  const queue = [...looks]
  await Promise.all([0, 1].map(async () => {
    for (let look; (look = queue.shift()); ) await looksRight(look)
  }))

  // Reading the file needs no connection, and after it these wines aren't new.
  await withImport({ server: { account: 'pro' } }, async (page) => {
    await pickImport(page, csv('Wine,Rating,Bottles', 'Harness Hill,4,1'))
    await button(page, 'Import 1 wine').click()
    await importTitle(page, 'Added 1 wine')
    await button(page, 'See my cellar').click()
    await importSheet(page).waitFor({ state: 'detached' })
    await page.context().setOffline(true)
    await pickImport(page, csv('Wine,Rating,Bottles', 'Harness Hill,4,1', 'Harness Creek,3,2'))
    await importTitle(page, '1 wine from your spreadsheet')
    assert.deepEqual(await lines(page), [
      'Ratings read as out of 5.',
      'Left out: 1 wine already in your cellar.',
      '1 wine of unknown type will be saved as Red: Harness Creek. After importing, open it and tap Edit.',
      COUNTS,
    ])
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(GRADES)
    await importSheet(page).getByRole('alert').filter({ hasText: 'Or empty that column' }).waitFor()
  })

  // A wine that waits for Pro with a score and a type goes in as it waits: it isn't named as Red.
  await withImport({}, async (page) => {
    await pickImport(page, csv('Wine,Rating,Type', 'Harness Hill,4,White'))
    await button(page, 'Keep for later').click()
    await button(page, 'See my cellar').click()
    await importSheet(page).waitFor({ state: 'detached' })
    await pickImport(page, csv('Wine', 'Harness Hill', 'Harness Creek'))
    assert.deepEqual(await lines(page), ['1 wine of unknown type will be saved as Red: Harness Creek. After importing, open it and tap Edit.'])
  })
}
