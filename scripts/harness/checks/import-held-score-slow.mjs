import assert from 'node:assert/strict'
import { BUSY, buyPro, closePro, goProFromImport, heldNames, importSheet, importTitle, later, pickImport, withImport } from '../check-helpers.mjs'

export const name = 'import: a slow or unanswered read for the waiting scores never blocks or loses the waiting wines (#939)'

const RATED = { name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from('Wine,Producer,Rating\nHarness One,House,9\nHarness Two,House,8') }
const unrated = { name: 'Harness One', winery: 'House', vintage: null, rating: 0, rating_enjoyment: 0, notes: '', tried_on: null, status: 'tried' }
const said = (server) => server.rows('Harness').map((row) => [row.name, Number(row.rating)]).sort()

/** Holds both, and has another phone add the first one unrated. */
async function holdTwo(page, server) {
  await pickImport(page, RATED)
  await goProFromImport(page)
  await closePro(page)
  server.edit(server.rows('')[0].id, unrated)
  await page.reload()
  await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
}

/** A request for whole wines that names none: the whole cellar. */
const wholeCellar = ({ method, url }) => method === 'GET' && url.searchParams.get('select') === '*' && !url.searchParams.get('id')?.startsWith('in.')

export const check = async () => {
  // A large cellar: reading all of it takes longer than the app waits.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await holdTwo(page, server)
    server.before = (request) => (wholeCellar(request) ? later(14_000).then(() => undefined) : undefined)
    await pickImport(page, { ...RATED, buffer: Buffer.from('Wine,Producer\nHarness Nine,House') })
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, 'Added 2 wines')
    await later(1500)
    assert.deepEqual([said(server), await heldNames(page)], [[['Harness Nine', 0], ['Harness One', 9], ['Harness Two', 8]], []])
  })

  // The read of the wine to rate fails: everything goes on waiting, and arrives at the next try.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await holdTwo(page, server)
    let down = true
    server.before = ({ method, url }) => (down && method === 'GET' && url.searchParams.get('select') === '*' && url.searchParams.get('id')?.startsWith('in.') ? BUSY : undefined)
    await pickImport(page, { ...RATED, buffer: Buffer.from('Wine,Producer\nHarness Nine,House') })
    await goProFromImport(page)
    await buyPro(page)
    await importTitle(page, "Your wines aren't in yet")
    assert.equal((await heldNames(page)).length, 3)
    assert.deepEqual(said(server), [['Harness One', 0]])
    down = false
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await importTitle(page, 'Added 2 wines')
    await later(1500)
    assert.match(await importSheet(page).locator('.rank-reveal-lead').innerText(), /Your score was added to 1 wine that was already there\./)
    assert.deepEqual([said(server), await heldNames(page)], [[['Harness Nine', 0], ['Harness One', 9], ['Harness Two', 8]], []])
  })

  // The score is queued and the new wines' save fails: the next try still says the score was added.
  await withImport({ server: { cellar: 20 } }, async (page, server) => {
    await holdTwo(page, server)
    await pickImport(page, { ...RATED, buffer: Buffer.from('Wine,Producer\nHarness Nine,House') })
    await goProFromImport(page)
    let down = true
    server.before = ({ method }) => (down && method === 'POST' ? BUSY : undefined)
    await buyPro(page)
    await importTitle(page, "Your wines aren't in yet")
    down = false
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await importTitle(page, 'Added 2 wines')
    await later(2500)
    assert.match(await importSheet(page).locator('.rank-reveal-lead').innerText(), /Your score was added to 1 wine that was already there\./)
    assert.deepEqual([said(server), await heldNames(page)], [[['Harness Nine', 0], ['Harness One', 9], ['Harness Two', 8]], []])
  })
}
