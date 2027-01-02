import assert from 'node:assert/strict'
import { later, withApp } from '../check-helpers.mjs'

export const name = 'A label scan keeps the type it states, or the style on the label, over the grape’s own; a tapped type is never changed (#745)'

/** The type and grape the AI states. Before #745 the grape's own colour won. */
const STATED = [
  ['Sparkling', 'Chardonnay'],
  ['Sparkling', 'Moscato'],
  ['Sparkling', 'Pinot Noir'],
  ['Sparkling', 'Pinot Meunier'],
  ['Sparkling', 'Shiraz'],
  ['Fortified', 'Touriga Nacional'],
  ['Dessert', 'Corvina'],
  ['Rosé', 'Chardonnay'],
  ['White', 'Pinot Noir'],
]
/** What is printed on the label, a line each, and what the on-device reader makes of it. */
const PRINTED = [
  [['Champagne Brut', 'Chardonnay', 'Pinot Noir'], 'Sparkling', 'Pinot Noir'],
  [['Blanc de Noirs', 'Pinot Noir'], 'Sparkling', 'Pinot Noir'],
  [['Brut Rosé Champagne', 'Pinot Noir'], 'Sparkling', 'Pinot Noir'],
  [['Domaine Chandon Brut', 'Chardonnay'], 'Sparkling', 'Chardonnay'],
  [['Rose', 'Grenache'], 'Rosé', 'Grenache'],
  [['White Zinfandel'], 'Rosé', 'Zinfandel'],
  [['Late Harvest Riesling'], 'Dessert', 'Riesling'],
  [['Tawny Port', 'Touriga Nacional'], 'Fortified', 'Port'],
  [['Chardonnay', 'Burgundy'], 'White', 'Chardonnay'],
  [['Pinot Noir', 'Port Phillip'], 'Red', 'Pinot Noir'],
  [['Cabernet Sauvignon', 'Imported by Hill Wines', 'Port Washington, NY'], 'Red', 'Cabernet Sauvignon'],
  [['Cascina delle Rose', 'Barbaresco', 'Nebbiolo'], 'Red', 'Nebbiolo'],
  [['Château Cheval Blanc', 'Merlot', 'Cabernet Franc'], 'Red', 'Cabernet Franc'],
  // Words about the wine that name a style leave the grape's type.
  [['Oak Ridge', 'Pinot Noir', 'Extended skin contact gives', 'deep colour'], 'Red', 'Pinot Noir'],
  [['Bodega Sur', 'Malbec', 'Vino Fino Tinto', 'Mendoza'], 'Red', 'Malbec'],
  [['Tenuta Alta', 'Sangiovese', 'Fino a 18 mesi in botte'], 'Red', 'Sangiovese'],
  // The producer after the style, with the grape named.
  [['Champagne Bollinger', 'Pinot Noir'], 'Sparkling', 'Pinot Noir'],
  [['Champagne Veuve Clicquot Brut', 'Chardonnay'], 'Sparkling', 'Chardonnay'],
  [['Cava Juve y Camps', 'Chardonnay'], 'Sparkling', 'Chardonnay'],
  [['Moet et Chandon Champagne', 'Pinot Noir'], 'Sparkling', 'Pinot Noir'],
  [['Rosé Château Minuty', 'Grenache'], 'Rosé', 'Grenache'],
  [['Late Harvest Selection', 'Santa Carolina', 'Sauvignon Blanc'], 'Dessert', 'Sauvignon Blanc'],
  [['Champagne Creek', 'Chardonnay'], 'White', 'Chardonnay'],
  // Below the two lines kept as winery and name.
  [['Hill House', 'Cuvee Anna', 'Pinot Noir', 'Brut'], 'Sparkling', 'Pinot Noir'],
]

const answer = (label) => ({ status: 200, body: { label: { name: 'Hill House', winery: 'Hill Estate', vintage: null, varietal: null, region: null, type: null, uncertain: [], ...label }, remaining: 28 } })
const nameField = (page) => page.getByPlaceholder('e.g. Barolo Riserva')
const summary = (page) => page.locator('.scan-summary').first()

async function openForm(page, list = 'cellar') {
  await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
  if (list === 'wishlist') await page.getByRole('button', { name: 'Want to try', exact: true }).click()
  await page.getByRole('button', { name: 'Type it in' }).click()
  await nameField(page).waitFor()
}
async function closeForm(page) {
  await page.keyboard.press('Escape')
  // It asks, unless nothing was read or typed.
  const discard = page.getByRole('alertdialog').getByRole('button', { name: 'Discard' })
  await discard.click({ timeout: 1500 }).catch(() => {})
  await nameField(page).waitFor({ state: 'detached' })
}
async function pickLabel(page, lines = ['x']) {
  const photo = await page.evaluate((printed) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1100, height: 700 })
    const draw = canvas.getContext('2d')
    draw.fillStyle = '#fff'
    draw.fillRect(0, 0, 1100, 700)
    draw.fillStyle = '#000'
    draw.font = '64px serif'
    printed.forEach((line, n) => draw.fillText(line, 100, 140 + n * 140))
    return canvas.toDataURL('image/png').split(',')[1]
  }, lines)
  await page.locator('.scan-box input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}
const reading = (page) => page.locator('.scan-btn').filter({ hasText: 'Reading label' })
/** Scans, and waits for the form's own answer to this scan. */
async function scan(page, lines) {
  await pickLabel(page, lines)
  await page.locator('.scan-pour-overlay').or(reading(page)).first().waitFor()
  await done(page)
}
const done = (page) => page.locator('.scan-btn:not([disabled])').waitFor({ timeout: 60_000 })
/** A type already known shows alone, and "Change type" brings back the rest. */
async function tapType(page, type) {
  const change = page.getByRole('button', { name: 'Change type' })
  if (await change.count()) await change.evaluate((button) => button.click())
  const chip = page.locator('.type-chips').getByText(type, { exact: true })
  assert.ok(await chip.isVisible(), `${type} can be tapped`)
  await chip.evaluate((button) => button.click())
}
/** The type picked and the grape in the form. */
async function shown(page) {
  const more = page.locator('.form-details-toggle[aria-expanded=false]')
  if (await more.count()) await more.evaluate((button) => button.click())
  const types = await page.locator('.type-chip[aria-checked=true]').allInnerTexts()
  return [types.join('+'), await page.locator('.varietal-select select').inputValue()]
}
const typeMarked = (page) => page.locator('.field.unsure').filter({ has: page.locator('.type-chips') }).count()

export const check = async () => {
  let label = {}
  let reply = () => answer(label)
  const routes = { 'POST /functions/v1/scan-label': () => reply() }

  await withApp({ account: 'pro', routes }, async (page) => {
    // Criterion 1, in both forms.
    for (const list of ['cellar', 'wishlist']) {
      for (const [type, varietal] of STATED) {
        await openForm(page, list)
        label = { type, varietal }
        await scan(page)
        assert.deepEqual(await shown(page), [type, varietal], `${list}: the scan says ${type}, ${varietal}`)
        await closeForm(page)
      }
    }

    // What was typed first can't turn a stated type back into a guess.
    await openForm(page)
    await nameField(page).fill('Whitestone Chardonnay')
    label = { type: 'White', varietal: 'Pinot Noir' }
    await scan(page)
    assert.deepEqual(await shown(page), ['White', 'Pinot Noir'], 'a name typed first')
    await closeForm(page)

    // Criterion 2: tapped before the scan.
    await openForm(page)
    await tapType(page, 'White')
    label = { type: 'Red', varietal: 'Merlot', uncertain: ['type'] }
    await scan(page)
    assert.deepEqual(await shown(page), ['White', ''], 'tapped White, the scan reads Merlot')
    assert.doesNotMatch(await summary(page).innerText(), /type|varietal|grape/)
    assert.equal(await typeMarked(page), 0, 'no mark on Type')
    // Nothing left for a second scan to fill in, but it did read the label.
    await scan(page)
    assert.equal(await summary(page).innerText(), 'The scan had nothing to add to what you entered.')
    await closeForm(page)

    // A rescan that changes nothing says so, with no type tapped.
    await openForm(page)
    label = { type: 'Red', varietal: 'Merlot' }
    await scan(page)
    await scan(page)
    assert.equal(await summary(page).innerText(), 'The scan had nothing to add to what you entered.')
    await closeForm(page)
    // A winery typed first, and a scan that reads only that.
    await openForm(page)
    await shown(page)
    await tapType(page, 'White')
    await page.getByLabel(/Winery|Producer/).first().fill('Hill Estate')
    label = { name: null }
    await scan(page)
    assert.equal(await summary(page).innerText(), 'The scan had nothing to add to what you entered.')
    await closeForm(page)

    // Criteria 3 and 2: a grape the tapped type can have stays, from the form or a scan.
    for (const grape of ['Chardonnay', 'Pinot Noir', 'Touriga Nacional']) {
      for (const type of ['Sparkling', 'Fortified', 'Dessert']) {
        await openForm(page)
        await shown(page)
        await page.locator('.varietal-select select').selectOption(grape)
        await tapType(page, type)
        assert.deepEqual(await shown(page), [type, grape], `${grape} in the form, tapped ${type}`)
        await closeForm(page)
      }
    }
    await openForm(page)
    await shown(page)
    await page.locator('.varietal-select select').selectOption('Chardonnay')
    await tapType(page, 'Red')
    assert.deepEqual(await shown(page), ['Red', ''], 'Red clears Chardonnay')
    await closeForm(page)

    // Criterion 4: a type from a scan can be replaced by the next one. Then criterion 7.
    await openForm(page)
    label = { type: 'Red' }
    await scan(page)
    assert.deepEqual(await shown(page), ['Red', ''])
    label = { type: 'Sparkling', varietal: 'Chardonnay' }
    await scan(page)
    assert.deepEqual(await shown(page), ['Sparkling', 'Chardonnay'], 'the second scan')
    for (const [what, failed] of [
      ['refused', () => ({ status: 500, body: { error: 'down', code: 'scan_failed' } })],
      ['unreadable', () => answer({ name: null, winery: null })],
    ]) {
      reply = failed
      await scan(page)
      assert.deepEqual(await shown(page), ['Sparkling', 'Chardonnay'], what)
    }
    let late
    reply = () => new Promise((resolve) => (late = () => resolve(answer({ type: 'Red', varietal: 'Merlot' }))))
    await pickLabel(page)
    await page.locator('.scan-pour-overlay').getByRole('button', { name: 'Cancel', exact: true }).click()
    for (let waited = 0; !late && waited < 40; waited++) await later(50)
    late?.()
    await later(300)
    assert.deepEqual(await shown(page), ['Sparkling', 'Chardonnay'], 'cancelled')

    await closeForm(page)

    // Criterion 6: "Use basic scan" when the AI can't be reached.
    await openForm(page)
    reply = () => null
    await scan(page, ['Champagne Brut', 'Chardonnay', 'Pinot Noir'])
    await page.getByRole('button', { name: 'Use basic scan' }).click()
    await summary(page).filter({ hasText: 'Basic scan on this phone' }).waitFor({ timeout: 60_000 })
    assert.deepEqual(await shown(page), ['Sparkling', 'Pinot Noir'], 'basic scan after a lost connection')

    // Saved as shown.
    const saves = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/rest/v1/wines') saves.push([request.postDataJSON()].flat()[0])
    })
    await page.locator('.wine-form-submit').click()
    await nameField(page).waitFor({ state: 'detached' })
    for (let waited = 0; !saves.length && waited < 100; waited++) await later(50)
    assert.deepEqual([saves[0]?.type, saves[0]?.varietal], ['Sparkling', 'Pinot Noir'], 'what is saved')
  })

  // Criterion 5: a saved wine's form has no scan at all.
  await withApp({ account: 'pro' }, async (page) => {
    await page.locator('.wine-list .wine-name').first().click()
    await page.locator('.wine-detail-edit').click()
    await nameField(page).waitFor()
    assert.equal(await page.locator('.scan-box').count(), 0, 'no scan when editing')
  })

  // Criterion 6: the on-device reader itself, on drawn labels.
  await withApp({ account: 'pro', aiScan: 'off' }, async (page) => {
    for (const [lines, type, varietal] of PRINTED) {
      await openForm(page)
      await scan(page, lines)
      assert.deepEqual(await shown(page), [type, varietal], lines.join(', '))
      await closeForm(page)
    }
    // A photo the phone can't read gives stray letters, which are not a label it read.
    await openForm(page)
    await nameField(page).fill('Cuvee Anna')
    await shown(page)
    await page.getByLabel(/Winery|Producer/).first().fill('Hill House')
    await scan(page, ['Wlk vnr etq', 'Jrrd ooa lm'])
    assert.match(await summary(page).innerText(), /^Couldn't read anything useful/, 'unreadable, with name and winery filled in')
    await scan(page, ['Hill House', 'Cuvee Anna'])
    assert.equal(await summary(page).innerText(), 'The scan had nothing to add to what you entered.')
    await closeForm(page)

    // Criterion 2: tapped before, and while the phone is reading.
    await openForm(page)
    await tapType(page, 'White')
    await scan(page, ['Hill House', 'Merlot'])
    assert.deepEqual(await shown(page), ['White', ''], 'tapped before a basic scan')
    assert.doesNotMatch(await summary(page).innerText(), /type|varietal/)
    await closeForm(page)
    await openForm(page)
    await pickLabel(page, ['Hill House', 'Pinot Noir'])
    await reading(page).waitFor()
    await tapType(page, 'Sparkling')
    assert.equal(await reading(page).count(), 1, 'tapped while it was still reading')
    await done(page)
    assert.deepEqual(await shown(page), ['Sparkling', 'Pinot Noir'], 'tapped during a basic scan')
    assert.doesNotMatch(await summary(page).innerText(), /type/)
  })
}
