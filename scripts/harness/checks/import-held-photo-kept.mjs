import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { USER_ID } from '../backend.mjs'
import { expireSession } from '../index.mjs'
import { BUSY, buyPro, fillOutbox, goProFromImport, heldNames, importSheet, importTitle, later, outbox, pickImport, wineCard, withImport } from '../check-helpers.mjs'

export const name = 'import on a nearly full phone: a photo that was never uploaded stays with the wine that waits for Pro, or in the queue, until it is in the account (#1026)'

const csv = (...lines) => ({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
const button = (page, label) => importSheet(page).getByRole('button', { name: label, exact: true })
const NO_ROOM = 'Could not import your wines: This phone has no room to keep them.'
/** About 60,000 characters, as a data URL. */
const noise = await sharp(randomBytes(130 * 130 * 3), { raw: { width: 130, height: 130, channels: 3 } }).jpeg({ quality: 95 }).toBuffer()
const PHOTO = `data:image/jpeg;base64,${noise.toString('base64')}`

/** Only `spare` more characters fit on the phone, in all, until `window.freeRoom()` or a restart. */
const fillPhone = (page, spare) => page.evaluate((spare) => {
  const set = Storage.prototype.setItem
  const used = (without) => Object.entries({ ...localStorage }).reduce((sum, [key, value]) => sum + (key === without ? 0 : key.length + value.length), 0)
  const room = used() + spare
  window.freeRoom = () => { Storage.prototype.setItem = set }
  Storage.prototype.setItem = function (key, value) {
    if (this === localStorage && used(key) + key.length + String(value).length > room) throw new DOMException('full', 'QuotaExceededError')
    set.call(this, key, value)
  }
}, spare)
const photosOf = (page, key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? '[]').map((each) => (each.wine ?? each).photos), `decanti.${key}.v1.${USER_ID}`)
const heldPhotos = (page) => photosOf(page, 'held-back-wines')
const queuedPhotos = (page) => photosOf(page, 'cellar-outbox')
/** A wine someone recorded, with a score and a photo, waits for Pro. */
const holdOne = (page) => page.evaluate(([id, wineId, photo]) => {
  const model = JSON.parse(localStorage.getItem(`decanti.cellar-cache.v1.${id}`))[0]
  localStorage.setItem(`decanti.held-back-wines.v1.${id}`, JSON.stringify([{ ...model, id: wineId, name: 'Harness One', winery: 'House', vintage: null, status: 'tried', photos: [photo] }]))
}, [USER_ID, randomUUID(), PHOTO])
const cellarShown = (page) => page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
async function restartOffline(page) {
  await expireSession(page)
  await page.context().setOffline(true)
  await page.reload()
  await cellarShown(page)
}
async function queueSent(page) {
  for (let i = 0; i < 150 && (await outbox(page)).length > 0; i++) await later(100)
  assert.deepEqual(await outbox(page), [])
}
const inAccount = (server) => server.rows('Harness').map((row) => [row.name, row.photo_urls.map((url) => url.startsWith('https:') || url.startsWith('http:'))])
async function refusedImport(page) {
  await pickImport(page, csv('Wine,Producer', 'Harness One,House'))
  await button(page, 'Import 1 wine').click()
  await importSheet(page).getByText(NO_ROOM, { exact: true }).waitFor({ timeout: 10_000 })
  assert.equal(await importSheet(page).getByRole('heading', { name: /^Added/ }).count(), 0)
}

export const check = async () => {
  await Promise.all([
    // The queue has no room for the photo: the wine keeps waiting with it. With room, the same button takes it in, once.
    withImport({ server: { cellar: 19 } }, async (page, server) => {
      await holdOne(page)
      await restartOffline(page)
      await fillPhone(page, 20_000)
      await refusedImport(page)
      assert.deepEqual([await heldPhotos(page), await outbox(page)], [[[PHOTO]], []])
      await page.evaluate(() => window.freeRoom())
      await button(page, 'Import 1 wine').click()
      await importTitle(page, 'Added 1 wine')
      assert.deepEqual([await heldNames(page), await queuedPhotos(page)], [[], [[PHOTO]]])
      // The app starts again before the connection is back.
      await page.reload()
      await cellarShown(page)
      assert.equal(await wineCard(page, 'Harness One').count(), 1)
      await page.context().setOffline(false)
      await queueSent(page)
      await later(1500)
      assert.deepEqual([inAccount(server), server.total(), await wineCard(page, 'Harness One').count()], [[['Harness One', [true]]], 20, 1])
    }),

    // Refused, and the app starts again: it still waits, and goes in once with its photo when the account is Pro.
    withImport({ server: { cellar: 19 } }, async (page, server) => {
      await holdOne(page)
      await restartOffline(page)
      await fillPhone(page, 20_000)
      await refusedImport(page)
      await page.reload()
      await cellarShown(page)
      assert.deepEqual([await heldPhotos(page), await outbox(page), await wineCard(page, 'Harness One').count()], [[[PHOTO]], [], 0])
      server.pro()
      await page.context().setOffline(false)
      await page.reload()
      await wineCard(page, 'Harness One').waitFor({ timeout: 15_000 })
      await later(1500)
      assert.deepEqual([inAccount(server), server.total(), await heldNames(page), await outbox(page)], [[['Harness One', [true]]], 20, [], []])
    }),

    // A wine let in earlier waits in the queue with its photo: the next import doesn't cost it that photo.
    withImport({ server: { cellar: 18 } }, async (page) => {
      await fillOutbox(page, ['Earlier One'], [PHOTO])
      await restartOffline(page)
      await fillPhone(page, 100)
      await refusedImport(page)
      assert.deepEqual([await outbox(page), await queuedPhotos(page)], [['upsert Earlier One'], [[PHOTO]]])
    }),

    // Nor do scores that go onto the account's own wines when Pro is bought: they wait until there is room.
    withImport({ server: { cellar: 20 } }, async (page, server) => {
      let busy = true
      await page.context().route('**/storage/v1/object/wine-photos/**', (route) =>
        busy && route.request().method() === 'POST' ? route.fulfill({ status: BUSY.status, headers: { 'access-control-allow-origin': '*' }, json: BUSY.body }) : route.fallback())
      await fillOutbox(page, ['Earlier One'], [PHOTO])
      await page.reload()
      await cellarShown(page)
      await pickImport(page, csv('Wine,Producer,Rating', 'Harness One,House,9'))
      await goProFromImport(page)
      server.edit(server.rows('')[0].id, { name: 'Harness One', winery: 'House', vintage: null, rating: 0, rating_enjoyment: 0, notes: '', tried_on: null, status: 'tried' })
      await fillPhone(page, 100)
      await buyPro(page)
      await importTitle(page, "Your wines aren't in yet")
      assert.deepEqual([await heldNames(page), await queuedPhotos(page)], [['Harness One'], [[PHOTO]]])
      busy = false
      await page.evaluate(() => window.freeRoom())
      // By itself, with the queue's next try.
      await importSheet(page).getByRole('heading', { name: 'Score added', exact: true }).waitFor({ timeout: 40_000 })
      await queueSent(page)
      assert.deepEqual([server.rows('Harness').map((row) => Number(row.rating)), server.rows('Earlier').map((row) => row.photo_urls.length), await heldNames(page)], [[9], [1], []])
    }),
  ])
}
