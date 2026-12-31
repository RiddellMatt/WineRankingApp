import assert from 'node:assert/strict'
import { buyPro, goProFromImport, heldNames, importSheet, importTitle, later, pickImport, withImport } from '../check-helpers.mjs'

export const name = 'import: paid for, but not in yet: the wines go in when the connection, the server or the app comes back, without a relaunch (#877)'

const NOT_YET = "Your wines aren't in yet"
const seeCellar = (page) => importSheet(page).getByRole('button', { name: 'See my cellar', exact: true }).click()
const arrived = (page) => page.locator('.toast').filter({ hasText: 'Added 30 wines to your cellar.' })
const inFront = (page, state) => page.evaluate((next) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next })
  document.dispatchEvent(new Event('visibilitychange'))
}, state)
/** Buys with the store's sheet held, so `meanwhile` happens before the store answers. */
async function buy(page, meanwhile) {
  await pickImport(page)
  await goProFromImport(page)
  await page.evaluate(() => (window.harnessStoreHold = true))
  await buyPro(page)
  await page.waitForFunction(() => window.harnessStoreEnd)
  await meanwhile()
  await page.evaluate(() => window.harnessStoreEnd())
  await importTitle(page, NOT_YET)
}
/** Counts uploads that overlap. */
function watch(server) {
  const seen = { now: 0, most: 0 }
  server.before = async (request) => {
    if (request.method !== 'POST') return undefined
    seen.most = Math.max(seen.most, ++seen.now)
    await later(400)
    seen.now--
    return undefined
  }
  return seen
}
const once = async (page, server, seen) => {
  await later(1000)
  assert.deepEqual([server.imported(), server.total(), await heldNames(page), seen.most], [[30, 30], 50, [], 1])
}

export const check = async () => {
  // The connection drops and comes back, with the sheet open: it moves on by itself.
  await withImport({}, async (page, server) => {
    const seen = watch(server)
    await buy(page, () => page.context().setOffline(true))
    await later(1000)
    assert.equal((await heldNames(page)).length, 30)
    await page.context().setOffline(false)
    await importTitle(page, 'Added 30 wines')
    await once(page, server, seen)
  })

  // With the sheet closed: a toast, on the Cellar tab.
  await withImport({}, async (page, server) => {
    const seen = watch(server)
    await buy(page, () => page.context().setOffline(true))
    await seeCellar(page)
    await importSheet(page).waitFor({ state: 'detached' })
    await page.locator('.wine-card').first().waitFor()
    await page.context().setOffline(false)
    await arrived(page).waitFor({ timeout: 10_000 })
    await once(page, server, seen)
  })

  // The server was busy, and the app was away meanwhile: coming back is enough. The two events together send once.
  await withImport({}, async (page, server) => {
    await buy(page, () => server.fail(1))
    await inFront(page, 'hidden')
    server.fail(0)
    await later(6000)
    assert.deepEqual(server.imported(), [0, 0], 'nothing is sent from the background')
    const seen = watch(server)
    await inFront(page, 'visible')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await importTitle(page, 'Added 30 wines')
    await once(page, server, seen)
  })

  // The server was busy and the app stays in front: the retry of unsent changes brings them in.
  await withImport({}, async (page, server) => {
    await buy(page, () => server.fail(1))
    const seen = watch(server)
    await later(6500)
    assert.ok(server.batches > 1, 'tried again')
    await importTitle(page, NOT_YET)
    server.fail(0)
    await importSheet(page).getByRole('heading', { name: 'Added 30 wines' }).waitFor({ timeout: 20_000 })
    await once(page, server, seen)
  })

  // Tried again by hand from the same file meanwhile: that error goes once the wines have arrived.
  await withImport({}, async (page, server) => {
    await buy(page, () => server.fail(1))
    await seeCellar(page)
    await importSheet(page).waitFor({ state: 'detached' })
    await pickImport(page)
    await importSheet(page).getByRole('button', { name: 'Import 30 wines', exact: true }).click()
    const error = importSheet(page).locator('.import-error')
    await error.waitFor()
    await later(500)
    assert.equal(await error.count(), 1, 'it stays until then')
    server.fail(0)
    await inFront(page, 'hidden')
    await inFront(page, 'visible')
    await importSheet(page).getByRole('heading', { name: /^Nothing new/ }).waitFor({ timeout: 20_000 })
    assert.equal(await error.count(), 0)
    assert.deepEqual([server.imported(), await heldNames(page)], [[30, 30], []])
  })

  // The server missed the purchase: back in the app, it is linked and the wines follow.
  await withImport({ linked: false }, async (page, server) => {
    await page.exposeFunction('harnessReconcile', () => (server.linkable ? (server.pro(), 'confirmed') : 'unknown'))
    await buy(page, () => {})
    const seen = watch(server)
    server.linkable = true
    await inFront(page, 'hidden')
    await inFront(page, 'visible')
    await importTitle(page, 'Added 30 wines')
    await once(page, server, seen)
  })
}
