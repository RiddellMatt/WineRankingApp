import assert from 'node:assert/strict'
import { TINY_PHOTO, expectUnsent, fillOutbox, later, outbox, saveWine, segments, tap, typeWine, unsentGone, wineCard, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'a send from the queue that is never answered ends and is tried again, and holds back nothing behind it; photos that take long but arrive get through (#580)'

/** Answers each photo upload with `answer(number)`: undefined never answers. */
async function photoStore(page, answer) {
  const store = { uploads: 0 }
  await page.context().route('**/storage/v1/object/wine-photos/**', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const go = answer(++store.uploads)
    if (go === undefined) return
    await go
    return route.fallback()
  })
  return store
}

export const check = async () => {
  await Promise.all([
    // QA's steps on #554: silent for 25 seconds, so the save and its first retry both hang.
    (async () => {
      let down = true
      const writes = wineWrites(() => (down ? new Promise(() => {}) : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await typeWine(page, 'Hung One')
        await page.locator('.wine-form-submit').click()
        await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 15_000 })
        await saveWineClosed(page)
        await expectUnsent(page, 1)
        // The retry is out. Changed meanwhile, both ways: they wait behind it.
        while (writes.tries.length < 2) await later(100)
        await typeWine(page, 'Later Two')
        await saveWine(page)
        await expectUnsent(page, 2, 14_000)
        assert.equal(writes.tries.length, 2, 'the queue went on without a connection')
        down = false
        await typeWine(page, 'Later Three')
        await saveWine(page)
        await unsentGone(page, 5000)
        assert.deepEqual(await outbox(page), [])
        assert.deepEqual([...writes.arrived].sort(), ['Hung One', 'Later Three', 'Later Two'], 'each once, without a relaunch')
        await page.reload()
        for (const wine of ['Hung One', 'Later Two', 'Later Three']) await wineCard(page, wine).waitFor()
        assert.equal((await segments(page))[0], 'Tried (27)')
      })
    })(),
    // "Try again" works after a retry that hung.
    (async () => {
      let down = true
      const writes = wineWrites(() => (down ? new Promise(() => {}) : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['Dinner Barolo'])
        await page.reload()
        await expectUnsent(page, 1, 20_000)
        down = false
        await tap(page, 'Try again')
        await unsentGone(page, 4000)
        assert.deepEqual(writes.arrived, ['Dinner Barolo'])
      })
    })(),
    // Two photos of 9 seconds each: 18 in all, and never 12 without an answer.
    (async () => {
      const writes = wineWrites(() => undefined)
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        const store = await photoStore(page, () => later(9000))
        await fillOutbox(page, ['Slow Photos'], [TINY_PHOTO, TINY_PHOTO.replace('Cgo=', 'CgoA')])
        await page.reload()
        await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 26_000 })
        assert.deepEqual([store.uploads, writes.arrived], [2, ['Slow Photos']], 'the photos, each once, then the wine')
      })
    })(),
    // A photo that never gets through waits, with its photo, and the wine behind it goes.
    (async () => {
      const writes = wineWrites(() => undefined)
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await photoStore(page, () => undefined)
        await fillOutbox(page, ['Stuck Photo'], [TINY_PHOTO])
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(3000)
        await typeWine(page, 'Behind It')
        await saveWine(page)
        await expectUnsent(page, 1, 16_000)
        assert.deepEqual([writes.arrived, await outbox(page)], [['Behind It'], ['upsert Stuck Photo']])
      })
    })(),
  ])
}

/** After a save that took too long: past the rank reveal, back to the cellar. */
async function saveWineClosed(page) {
  const reveal = page.locator('.rank-reveal-panel')
  if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
}
