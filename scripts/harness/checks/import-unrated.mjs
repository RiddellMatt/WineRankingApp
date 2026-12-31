import assert from 'node:assert/strict'
import { closePro, buyPro, goProFromImport, heldNames, importSheet, importTitle, later, looks, pickImport, tap, withImport } from '../check-helpers.mjs'
import { expireSession } from '../index.mjs'

export const name = 'import: wines without a rating go in only when asked, unrated, after the rated ones, once each, and a file with no ratings column works (#939, #982, #996)'

const csv = (...lines) => ({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
const named = (title, count, more = '') => Array.from({ length: count }, (_, n) => `${title} ${n}${more}`)
const MIXED = csv('Wine,Rating', ...named('Harness Bare', 4, ','), ...named('Harness Scored', 3, ',4'))
const BARE = csv('Wine', ...named('Harness Bare', 12))
const CELLARTRACKER = csv('iWine,Quantity,Pending,Vintage,Wine,Locale,Producer', ...Array.from({ length: 3 }, (_, n) => `${n + 1},${n + 2},0,2019,Harness Bare ${n},France,House`))

const button = (page, label) => importSheet(page).getByRole('button', { name: label, exact: true })
const lead = async (page) => (await importSheet(page).locator('.rank-reveal-lead').allInnerTexts()).join(' | ')
const toggle = (page) => importSheet(page).getByRole('switch', { name: /^Also add/ })
const ratings = (server) => server.rows('Harness').map((row) => [row.name, Number(row.rating), row.status]).sort()
const onScreen = (locator) => locator.evaluate((element) => {
  const { left, top, bottom, width } = element.getBoundingClientRect()
  return [top + 2, bottom - 2].every((y) => element.contains(document.elementFromPoint(left + width / 2, y)))
})
const noZero = async (page, where) => assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /(^|[^\d.])0(\.0)?\/10/, `${where}: 0/10`)

async function looksRight(look) {
  const at = Object.values(look).join(' ')
  const shot = (page, what) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/unrated-${what}-${at.replaceAll(' ', '-')}.png` })
  await withImport({ server: { cellar: 15 }, tabBar: 'ios', ...look }, async (page, server) => {
    await pickImport(page, MIXED)
    // Off: what it always did.
    await importTitle(page, '3 wines from your spreadsheet')
    assert.equal(await toggle(page).isChecked(), false, at)
    assert.equal(await button(page, 'Import 3 wines').count(), 1, at)
    const row = importSheet(page).locator('.import-unrated')
    assert.equal((await row.innerText()).replace(/\s+/g, ' ').trim(), "Also add 4 wines without a rating They go in as wines you've had, not rated yet.", at)
    await row.evaluate((element) => element.scrollIntoView({ block: 'end' }))
    assert.ok(await onScreen(row), `${at}: the switch can't be reached`)
    assert.ok((await row.boundingBox()).height >= 44, `${at}: the switch is under 44px`)
    await shot(page, 'off')
    await row.click()
    await importTitle(page, '7 wines from your spreadsheet')
    assert.ok(await onScreen(row), `${at}: the switch left the screen when it was tapped`)
    assert.equal(await lead(page), "Your free cellar has room for 5 more, so we'll add 5 now, your best-rated first. The other 2 stay on this device and go in as soon as you go Pro.", at)
    assert.equal(await importSheet(page).locator('.import-top li').count(), 3, `${at}: only rated wines are listed`)
    assert.ok(await onScreen(button(page, 'Import 5')), at)
    await noZero(page, at)
    await shot(page, 'on')
    await button(page, 'Import 5').click()
    await importTitle(page, 'Added 5 wines')
    assert.equal(await lead(page), "2 wines aren't rated yet. Open one and tap Rate it. 2 wines will go in when you go Pro.", at)
    await shot(page, 'done')
    assert.deepEqual(ratings(server).map(([, rating, status]) => [rating, status]), [[0, 'tried'], [0, 'tried'], [8, 'tried'], [8, 'tried'], [8, 'tried']], at)
    assert.equal((await heldNames(page)).length, 2, at)

    // No ratings column.
    await button(page, 'See my cellar').click()
    await importSheet(page).waitFor({ state: 'detached' })
    await pickImport(page, CELLARTRACKER)
    assert.match(await lead(page), /They'll go in as wines? you've had, not rated yet\. \| We didn't find a ratings column\. Pick the column$|^Your free cellar is full/, at)
    assert.equal(await toggle(page).count(), 0, at)
    const link = button(page, 'Pick the column')
    await link.evaluate((element) => element.scrollIntoView({ block: 'end' }))
    assert.ok(await onScreen(link), `${at}: the link can't be reached`)
    await shot(page, 'no-column')
    await link.click()
    await importTitle(page, 'Which columns are which?')
    assert.deepEqual(await importSheet(page).locator('select').evaluateAll((all) => all.map((one) => one.selectedOptions[0].text)), ['Wine', "They aren't in this file"], at)
    assert.ok(await onScreen(button(page, 'Continue')), at)
    await shot(page, 'columns')
    await button(page, 'Continue').click()
    await link.waitFor()
  })
}

export const check = async () => {
  const queue = [...looks]
  await Promise.all([0, 1].map(async () => {
    for (let look; (look = queue.shift()); ) await looksRight(look)
  }))

  // Switched off after "Go Pro" held them: only the rated ones wait. Then on again and bought: every wine once.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await pickImport(page, MIXED)
    await toggle(page).check()
    await goProFromImport(page)
    await closePro(page)
    assert.equal((await heldNames(page)).length, 7)
    await toggle(page).uncheck()
    assert.deepEqual((await heldNames(page)).sort(), named('Harness Scored', 3))
    await toggle(page).check()
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, 'Added 7 wines')
    assert.match(await lead(page), /^They are in your cellar now\. .* 4 wines aren't rated yet\. Open one and tap Rate it\.$/)
    assert.deepEqual([server.imported('Harness'), await heldNames(page)], [[7, 7], []])

    // One was rated since: the same file again finds nothing new and sends nothing.
    server.edit(server.rows('Harness Bare 1')[0].id, { rating: 9, rating_enjoyment: 9 })
    await page.reload()
    await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
    const before = [ratings(server), server.batches]
    await pickImport(page, MIXED)
    await importTitle(page, 'Nothing new in your spreadsheet')
    assert.equal(await importSheet(page).locator('.import-skipped').last().innerText(), 'Left out: 7 wines already in your cellar.')
    assert.deepEqual([await toggle(page).count(), await button(page, 'Pick the column').count()], [0, 0])
    assert.deepEqual([ratings(server), server.batches], before)
  })

  // A list with one column, all of it waiting for Pro, picked twice: held once.
  await withImport({ server: { cellar: 15 } }, async (page, server) => {
    for (const again of [false, true]) {
      await pickImport(page, BARE)
      if (!again) assert.match(await lead(page), /^Your free cellar has room for 5 more, so we'll add 5 now\. .* \| None of these have your rating\. They'll go in as wines you've had, not rated yet\. \| We didn't find a ratings column\. Pick the column$/)
      await button(page, again ? 'Keep for later' : 'Import 5').click()
      await importTitle(page, again ? 'Saved for later' : 'Added 5 wines')
      await button(page, 'See my cellar').click()
      await importSheet(page).waitFor({ state: 'detached' })
      assert.deepEqual([server.imported('Harness'), (await heldNames(page)).length], [[5, 5], 7])
    }
    await noZero(page, 'cellar')
    const card = page.locator('.wine-card', { hasText: 'Harness Bare' }).first()
    assert.equal(await card.locator('.wine-side p').innerText(), 'Not rated')
  })

  // Offline they queue like rated ones, and a failed save keeps the switch and says what it said.
  await withImport({ server: { account: 'pro' } }, async (page, server) => {
    await pickImport(page, MIXED)
    await toggle(page).check()
    server.fail(1)
    await button(page, 'Import 7 wines').click()
    await importSheet(page).getByRole('alert').filter({ hasText: 'Could not import your wines' }).waitFor({ timeout: 60_000 })
    assert.equal(await toggle(page).isChecked(), true)
    server.fail(0)
    // Opened without signal, with a session that ran out: the account's changes wait on the phone.
    await expireSession(page)
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
    await pickImport(page, MIXED)
    await toggle(page).check()
    await button(page, 'Import 7 wines').click()
    await importTitle(page, 'Added 7 wines')
    assert.equal(await lead(page), "4 wines aren't rated yet. Open one and tap Rate it.")
    await tap(page, 'See my cellar')
    await page.context().setOffline(false)
    const deadline = Date.now() + 60_000
    while (Date.now() < deadline && server.imported('Harness')[0] < 7) await later(200)
    assert.deepEqual(ratings(server).map(([, rating]) => rating), [0, 0, 0, 0, 8, 8, 8])
  })

  // A ratings title in another language is read. Numbers under another title are asked about, and named if left (#939).
  await withImport({ server: { account: 'pro' } }, async (page) => {
    await pickImport(page, csv('Wine,Producer,Punti', 'Harness Punti,House,18/20'))
    assert.match(await importSheet(page).locator('.import-top').innerText(), /9(\.0)?\/10/)
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(csv('Wine,Producer,My number', 'Harness Number,House,8'))
    await importTitle(page, 'Which columns are which?')
    await button(page, 'Continue').click()
    await importTitle(page, '1 wine from your spreadsheet')
    assert.match(await lead(page), / \| We didn't use “My number” as your rating\. Pick the column$/)

    // Somebody else's scores: no question, named, and theirs to pick on purpose (#996).
    await button(page, 'Choose a different file').click()
    await importSheet(page).locator('input[type=file]').setInputFiles(csv('Wine,Critic score', 'Harness Hill,92', 'Harness Creek,88'))
    await importTitle(page, '2 wines from your spreadsheet')
    assert.match(await lead(page), / \| We didn't use “Critic score” as your rating\. Pick the column$/)
    await button(page, 'Pick the column').click()
    await importTitle(page, 'Which columns are which?')
    await importSheet(page).locator('select').nth(1).selectOption({ label: 'Critic score' })
    await button(page, 'Continue').click()
    await importTitle(page, '2 wines from your spreadsheet')
    assert.match(await importSheet(page).locator('.import-top').innerText(), /8\.5\/10[\s\S]*7\.5\/10/)
  })
}
