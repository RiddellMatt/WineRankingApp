import assert from 'node:assert/strict'
import { NOW, USER_ID, wineRow, withRows } from '../backend.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'the cellar never hides a wine without saying why: search, filters and tabs together, on long lists and short ones, and a wine to try says its type (#1014)'

const row = (n, status, more) => ({ ...wineRow(n % 8, status, USER_ID, NOW), id: `55555555-0000-4000-8000-${status === 'tried' ? 1 : 2}${String(n).padStart(11, '0')}`, ...more })
const SHORT = [
  row(0, 'tried', { name: 'Alpha Barolo', vintage: '2016', type: 'Red', tasting_tags: ['oaky'] }),
  row(1, 'tried', { name: 'Beta Chablis', type: 'White', tasting_tags: ['fruity'] }),
  row(2, 'tried', { name: 'Gamma Rioja', type: 'Red' }),
  row(3, 'tried', { name: 'Delta Syrah', type: 'Red' }),
]
const LONG = [...SHORT, ...Array.from({ length: 20 }, (_, n) => row(n + 4, 'tried', { name: `Cellar wine ${n}`, type: n % 2 ? 'White' : 'Red' }))]
const TO_TRY = [
  row(0, 'wishlist', { name: 'Vouvray Sec', type: 'White', varietal: 'Chenin Blanc', region: 'Loire' }),
  row(1, 'wishlist', { name: 'Bandol Rouge', type: 'Red' }),
]
const cellar = (tried) => ({ 'GET /rest/v1/wines': () => withRows({ status: 200, headers: {} }, [...tried, ...TO_TRY]) })

const search = (page) => page.getByRole('searchbox', { name: 'Search by name, winery, region or tag' })
const chips = (page) => page.locator('.cellar-filter-on')
const sheet = (page) => page.locator('.cellar-view-sheet')
const heading = (page) => page.locator('.cellar-no-match h2').innerText()
const names = (page) => page.locator('.wine-list .wine-name, .wishlist-list .wine-name').allInnerTexts()
const button = (page, label) => page.locator('.content').getByRole('button', { name: label, exact: true })
const side = (page, label) => page.locator('.cellar-segment-btn').filter({ hasText: label }).click()

async function filterBy(page, label) {
  await page.locator('.cellar-order-btn').click()
  await sheet(page).getByRole('button', { name: new RegExp(`^${label}, \\d+ wines?$`) }).click()
  await sheet(page).locator('.btn.primary').click()
  await sheet(page).waitFor({ state: 'detached' })
}

/** Search alone, a filter alone, both, and a match that is only on the other side. */
async function longList(page) {
  await page.locator('.wine-card').first().waitFor()

  // A list to try with fewer than five wines still gets the search, and shows what was promised.
  await search(page).fill('vouvray')
  assert.equal(await heading(page), 'No “vouvray” in the wines you’ve tried')
  await button(page, 'See 1 in Want to try').click()
  assert.equal(await search(page).inputValue(), 'vouvray', 'the search was dropped')
  assert.deepEqual(await names(page), [`Vouvray Sec ${TO_TRY[0].vintage}`.trim()])
  await side(page, 'Tried')
  assert.equal(await search(page).inputValue(), 'vouvray', 'the search was dropped on the way back')
  await button(page, 'Clear search').last().click()

  await filterBy(page, 'White')
  // Both, and the filter is what hides it: say so, and take only the filter off.
  await search(page).fill('alpha')
  assert.equal(await heading(page), 'Your filters hide 1 match for “alpha”')
  await button(page, 'Show it without filters').click()
  assert.equal(await search(page).inputValue(), 'alpha', 'the search went with the filters')
  assert.equal(await chips(page).count(), 0)
  assert.equal((await names(page)).length, 1)

  // Or only the search, which leaves the filter and its chip.
  await filterBy(page, 'White')
  await button(page, 'Clear search').last().click()
  assert.equal(await chips(page).count(), 1, 'the filter went with the search')

  // Both, and no such wine on this side at all.
  await search(page).fill('nothing like this')
  assert.equal(await heading(page), 'No “nothing like this” in the wines you’ve tried')
  await button(page, 'Clear search').last().click()

  // A type carried to Want to try shows as a chip there, and can hide a match there too.
  await side(page, 'Want to try')
  assert.equal(await chips(page).innerText(), 'White', 'a filter is on and nothing says so')
  await search(page).fill('bandol')
  assert.equal(await heading(page), 'Your filters hide 1 match for “bandol”')
  await button(page, 'Show it without filters').click()
  assert.deepEqual((await names(page)).map((n) => n.startsWith('Bandol')), [true])
  await button(page, 'Clear search').click()
  assert.equal((await names(page)).length, 2)

  // A filter alone.
  await side(page, 'Tried')
  await filterBy(page, 'Red')
  await page.locator('.cellar-order-btn').click()
  await sheet(page).getByRole('button', { name: 'Clear filters' }).click()
  assert.equal(await chips(page).count(), 0)
}

/** Four wines: no search or filters, until a tag is tapped in a wine's details. */
async function shortList(page) {
  await page.locator('.wine-card').first().waitFor()
  assert.equal(await search(page).count(), 0, 'a list of four has no search to begin with')

  await page.locator('.wine-main').filter({ hasText: 'Alpha Barolo' }).click()
  await page.locator('.wine-detail-sheet').getByRole('button', { name: 'Oaky' }).click()
  await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
  assert.equal(await chips(page).innerText(), 'Oaky')
  await search(page).fill('beta')
  assert.equal(await heading(page), 'Your filters hide 1 match for “beta”')
  await page.getByRole('button', { name: 'Remove filter Oaky' }).click()
  assert.equal(await search(page).inputValue(), 'beta', 'a search is on with no box to show it')
  assert.equal((await names(page)).length, 1)

  // Taking the last thing off leaves the box where it is.
  await search(page).fill('')
  assert.equal(await search(page).count(), 1, 'the box went from under the typing')
  assert.equal((await names(page)).length, 4)

  // Nor does the sheet vanish when its own button takes the last filter off.
  await filterBy(page, 'White')
  await page.locator('.cellar-order-btn').click()
  await sheet(page).getByRole('button', { name: 'Clear filters' }).click()
  assert.equal(await sheet(page).count(), 1, 'the sheet vanished')
  await sheet(page).locator('.btn.primary').click()
  await sheet(page).waitFor({ state: 'detached' })

  // Leaving the list and coming back, with nothing on, is as it was.
  await side(page, 'Want to try')
  await side(page, 'Tried')
  assert.equal(await search(page).count(), 0)

  // Want to try says the type in words, and two vintages don't sound the same.
  await side(page, 'Want to try')
  assert.match(await page.locator('.wishlist-card').filter({ hasText: 'Vouvray' }).locator('.wine-meta').innerText(), /^White · Chenin Blanc · Loire$/)
  await side(page, 'Tried')
  assert.equal(await page.getByRole('button', { name: /^(Un)?[Ff]avorite Alpha Barolo 2016$/ }).count(), 1, 'the heart leaves out the vintage')
}

export const check = async () => {
  await withApp({ account: 'pro', size: '375x667', tabBar: 'ios', routes: cellar(LONG) }, longList)
  await withApp({ account: 'pro', size: '375x667', tabBar: 'ios', routes: cellar(SHORT) }, shortList)
}
