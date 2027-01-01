import assert from 'node:assert/strict'
import { NOW, USER_ID, wineRow, withRows } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { WAYS_IN, looks, tap, withApp } from '../check-helpers.mjs'

export const name = 'the cellar: search, order and heading stay deep in 200 wines, one sheet narrows with true counts, a chip and a heart take one tap, no matches has a way out, and an empty cellar fills from its top (#1014)'

const TAGS = ['oaky', 'fruity']
/** 200 bottles from the harness's 24, each with its own id; every fifth is a favorite, every fourth has a tag. */
const MANY = Array.from({ length: 200 }, (_, n) => ({
  ...wineRow(n % 24, 'tried', USER_ID, NOW),
  id: `44444444-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
  added_at: NOW - n * 86_400_000,
  rating_buy_again: n % 5 === 0 ? 10 : null,
  tasting_tags: n % 4 === 0 ? [TAGS[(n / 4) % 2]] : [],
}))
const cellar = (rows) => ({ 'GET /rest/v1/wines': () => withRows({ status: 200, headers: {} }, rows) })
const count = (page) => page.locator('.wine-list .wine-card').count()
const scrolled = (page) => page.locator('.content').evaluate((element) => element.scrollTop)
const scrollTo = (page, top) => page.locator('.content').evaluate((element, y) => { element.scrollTop = y }, top)
const order = (page) => page.locator('.cellar-order-btn')
const sheet = (page) => page.locator('.cellar-view-sheet')
const search = (page) => page.getByRole('searchbox', { name: 'Search by name, winery, region or tag' })
const option = (page, label) => sheet(page).getByRole('button', { name: new RegExp(`^${label}, \\d+ wines?$`) })
const promised = async (locator) => Number(/, (\d+) wine/.exec(await locator.getAttribute('aria-label'))[1])
const until = (page, wines) => page.waitForFunction((n) => document.querySelectorAll('.wine-list .wine-card').length === n, wines)

/** What a finger would touch in the middle of it. */
const onTop = (locator) => locator.evaluate((element) => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
})

async function deepInTheList(page, at) {
  await page.locator('.wine-card').first().waitFor()
  await scrollTo(page, 9000)
  assert.ok((await scrolled(page)) > 8000, `${at}: not deep in the list`)
  for (const part of [search(page), order(page)]) assert.ok(await onTop(part), `${at}: covered or gone when scrolled`)
  // The heading on top is the one the first wine under it belongs to.
  const { heading, score } = await page.evaluate(() => {
    const bar = document.querySelector('.cellar-bar').getBoundingClientRect()
    const band = document.elementFromPoint(30, bar.bottom + 10).closest('.cellar-band')
    const card = document.elementFromPoint(innerWidth / 2, band.getBoundingClientRect().bottom + 4).closest('.wine-card')
    return { heading: band.querySelector('h2').textContent, score: parseFloat(card.querySelector('.score-readout-num').textContent) }
  })
  assert.equal(heading, score >= 9 ? '9 and up' : `In the ${Math.floor(score)}s`, `${at}: the wrong heading is on top`)

  await search(page).fill('cloudy')
  await until(page, MANY.filter((wine) => wine.name.startsWith('Cloudy')).length)
  assert.ok(await onTop(search(page)), `${at}: search went away while typing`)
  assert.ok(await page.locator('.wine-card').first().evaluate((card) => card.getBoundingClientRect().top >= document.querySelector('.cellar-bar').getBoundingClientRect().bottom - 0.5), `${at}: the first match is under the search bar`)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await until(page, MANY.length)
}

async function oneSheet(page, at) {
  assert.match(await order(page).getAttribute('aria-label'), /^Sort by, Best first\. No filters on$/, at)
  await order(page).click()
  for (const label of ['Best first', 'Highest price', 'A to Z', 'Newest vintage', 'Recently added']) {
    await sheet(page).getByRole('button', { name: label, exact: true }).click()
    assert.equal(await order(page).locator('.cellar-order-label').textContent(), label, at)
  }
  await sheet(page).getByRole('button', { name: 'Best first', exact: true }).click()

  // Each choice, on top of the ones before it, leaves the number it promised.
  for (const [label, chip] of [['White', 'White'], ['Favorites', 'Favorites'], ['Oaky', 'Oaky']]) {
    const choice = option(page, label)
    const wines = await promised(choice)
    await choice.click()
    assert.equal(await choice.getAttribute('aria-pressed'), 'true', at)
    assert.equal(await sheet(page).locator('.btn.primary').innerText(), `Show ${wines} ${wines === 1 ? 'wine' : 'wines'}`, `${at}: ${label}`)
    assert.equal(await count(page), wines, `${at}: ${label}`)
    assert.equal(await page.locator('.cellar-filter-on').filter({ hasText: chip }).count(), 1, `${at}: no ${chip} chip`)
  }
  const expected = MANY.filter((wine) => wine.type === 'White' && wine.rating_buy_again && wine.tasting_tags.includes('oaky')).length
  assert.equal(await count(page), expected, `${at}: three filters`)
  await assertClearOfTabBar(sheet(page).locator('.btn.primary'))
  await sheet(page).locator('.btn.primary').click()
  await sheet(page).waitFor({ state: 'detached' })
  assert.match(await order(page).getAttribute('aria-label'), /3 filters on$/, at)

  await page.getByRole('button', { name: 'Remove filter Oaky' }).click()
  await page.getByRole('button', { name: 'Remove filter Favorites' }).click()
  await until(page, MANY.filter((wine) => wine.type === 'White').length)
  assert.equal(await page.locator('.cellar-filter-on').count(), 1, at)
  await page.getByRole('button', { name: 'Remove filter White' }).click()
  await until(page, MANY.length)
}

async function noMatches(page, at) {
  // Bandol is only among the wines to try, and a type is picked that would hide it there.
  await order(page).click()
  await option(page, 'White').click()
  await sheet(page).locator('.btn.primary').click()
  await search(page).fill('bandol')
  await page.locator('.cellar-no-match').waitFor()
  await page.getByRole('button', { name: 'See 1 in Want to try' }).click()
  await page.locator('.wishlist-card .wine-name').filter({ hasText: 'Bandol' }).waitFor()
  await page.locator('.cellar-segment-btn').filter({ hasText: 'Tried' }).click()
  await search(page).fill('nothing like this')
  assert.match(await page.locator('.cellar-no-match h2').innerText(), /^No “nothing like this” in the wines you’ve tried$/, at)
  await page.getByRole('button', { name: 'Clear search' }).last().click()
  await until(page, MANY.length)
}

async function oneTapHeart(page, at) {
  const card = page.locator('.wine-card').nth(1)
  const heart = card.locator('.wine-favorite-btn')
  const before = await heart.getAttribute('aria-pressed')
  const { width, height } = await heart.boundingBox()
  assert.ok(width >= 44 && height >= 44, `${at}: the heart is ${width}x${height}`)
  // Its corners, where a miss would open the wine.
  await heart.click({ position: { x: 3, y: 3 } })
  await page.waitForFunction(([was]) => document.querySelectorAll('.wine-card')[1].querySelector('.wine-favorite-btn').getAttribute('aria-pressed') !== was, [before])
  assert.equal(await page.locator('.wine-detail-sheet').count(), 0, `${at}: the heart opened the wine`)
  await card.click({ position: { x: 8, y: 8 } })
  await page.locator('.wine-detail-sheet').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
}

async function emptyCellar(look) {
  const at = Object.values(look).join(' ')
  await withApp({ ...look, account: 'signed-out', tabBar: 'ios' }, async (page) => {
    await tap(page, WAYS_IN[2])
    const pick = page.getByRole('button', { name: 'Pick 3 wines you’ve loved' })
    await pick.waitFor()
    assert.equal(await page.locator('.content .btn.primary').count(), 1, `${at}: one red button`)
    for (const wayIn of [pick, page.getByRole('button', { name: 'Scan a label' }), page.getByRole('button', { name: /^Import your wines/ })]) {
      if (look.textScale !== 100) await wayIn.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await assertClearOfTabBar(wayIn)
      assert.ok(await onTop(wayIn), `${at}: "${await wayIn.innerText()}" is covered`)
    }
    // Scrolled as far as it goes, as someone would be to read it all, then three wines arrive (#986).
    await scrollTo(page, 9999)
    if (look.textScale === 150 && look.size === '375x667') assert.ok((await scrolled(page)) > 0, `${at}: nothing to scroll, so this proves nothing`)
    await pick.evaluate((element) => element.click())
    for (let n = 0; n < 3; n++) await page.locator('.loved-wine').nth(n).click()
    await page.getByRole('button', { name: /^Next: score/ }).click()
    await page.getByRole('button', { name: 'Add 3 wines to your cellar' }).click()
    await page.locator('.loved-wines').waitFor({ state: 'detached' })
    await page.locator('.wine-list .wine-card').nth(2).waitFor()
    assert.equal(await scrolled(page), 0, `${at}: the cellar didn't open at its top`)
  })
}

export const check = async () => {
  const walks = [
    ...looks.map((look) => () => withApp({ ...look, account: 'pro', tabBar: 'ios', routes: cellar([...MANY, ...Array.from({ length: 8 }, (_, n) => wineRow(n, 'wishlist', USER_ID, NOW))]) }, async (page) => {
      const at = Object.values(look).join(' ')
      await deepInTheList(page, at)
      await oneSheet(page, at)
      await noMatches(page, at)
      await oneTapHeart(page, at)
      await scrollTo(page, 9000)
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Cellar' }).click()
      await page.waitForFunction(() => document.querySelector('.content').scrollTop === 0)
    })),
    ...looks.map((look) => () => emptyCellar(look)),
    // Five names show on a small phone.
    () => withApp({ account: 'pro', size: '375x667', tabBar: 'ios' }, async (page) => {
      const fifth = page.locator('.wine-list .wine-name').nth(4)
      await fifth.waitFor()
      await assertClearOfTabBar(fifth)
      assert.match(await page.locator('.cellar-band').first().innerText(), /^9 and up\s+5 wines$/)
    }),
  ]
  const failed = []
  await Promise.all([0, 1, 2].map(async () => {
    for (let walk; (walk = walks.shift()); ) await walk().catch((error) => failed.push(error.message))
  }))
  assert.equal(failed.length, 0, failed.join('\n'))
}
