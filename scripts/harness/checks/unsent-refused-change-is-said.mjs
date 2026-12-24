import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { BUSY, DOWN, TINY_PHOTO, deleteWine, expectUnsent, fillOutbox, hide, later, outbox, saveWine, typeWine, unsentGone, unsentLine, watchUnsent, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'a change the account keeps refusing is said above the cellar, from every way it can fail, and never during a first send (#524, criteria 1 to 3)'

export const check = async () => {
  const answers = { 500: DOWN, 503: BUSY, 429: { status: 429, body: { message: 'Too many requests' } }, dropped: null }
  await Promise.all(Object.entries(answers).flatMap(([name, answer]) => ['save', 'removal', 'launch', 'reconnect', 'resume'].map(async (way) => {
    let refuse = true
    const writes = wineWrites(() => (refuse ? answer : undefined))
    await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
      const what = `${way}, ${name}`
      if (way === 'save') {
        await typeWine(page, 'Dinner Barolo')
        await saveWine(page)
      } else if (way === 'removal') await deleteWine(page, 'Whispering Angel')
      else if (way === 'launch') {
        await fillOutbox(page, ['Dinner Barolo'])
        await page.reload()
      } else if (way === 'reconnect') {
        await page.context().setOffline(true)
        await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
        await fillOutbox(page, ['Dinner Barolo'])
        assert.equal(await unsentLine(page).count(), 0, `${what}: not while offline`)
        await page.context().setOffline(false)
      } else {
        await hide(page, true)
        await fillOutbox(page, ['Dinner Barolo'])
        await hide(page, false)
      }
      await expectUnsent(page, 1).catch(() => assert.fail(`${what}: no line`))
      await page.locator('.cellar-segment-btn').nth(1).click()
      await expectUnsent(page, 1)
      refuse = false
      await unsentGone(page, 30_000).catch(() => assert.fail(`${what}: the line stayed`))
      assert.deepEqual([await outbox(page), writes.arrived.length], [[], 1], what)
    })
  })))
  // The photo store is busy: the wine waits for its photo.
  let busy = true
  const files = new Set()
  const photoWrites = wineWrites(() => undefined)
  await withApp({ account: 'pro', routes: photoWrites.routes }, async (page) => {
    await page.context().route('**/storage/v1/object/**', (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace('/storage/v1/object/', '')
      const answer = (status, body) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
      if (request.method() === 'OPTIONS') return route.fallback()
      if (path === 'list/wine-photos') return answer(200, [...files].filter((file) => file.startsWith(request.postDataJSON().prefix)).map((file) => ({ name: file.split('/').at(-1) })))
      if (request.method() === 'DELETE') {
        for (const file of request.postDataJSON().prefixes) files.delete(file)
        return answer(200, [])
      }
      if (request.method() !== 'POST') return route.fallback()
      // The first photo gets in and the second doesn't, so a failed try leaves a file behind.
      if (busy && files.size === 1) return answer(503, { statusCode: '503', message: 'Service Unavailable' })
      files.add(path.replace('wine-photos/', ''))
      return answer(200, { Id: '1', Key: path })
    })
    await fillOutbox(page, ['Photo Barolo'], [TINY_PHOTO, 'data:image/png;base64,iVBORw0KGgoA'])
    await page.reload()
    await expectUnsent(page, 1)
    assert.equal(files.size, 1, 'one photo was left behind')
    assert.deepEqual(photoWrites.arrived, [])
    busy = false
    await unsentGone(page)
    assert.deepEqual([photoWrites.arrived, files.size], [['Photo Barolo'], 2], 'no extra files remain')
  })
  // A first send that is slow, on launch and from the form, and one that works.
  await Promise.all([3000, 0].map(async (ms) => {
    const writes = wineWrites(() => later(ms).then(() => undefined))
    await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
      await watchUnsent(page)
      await fillOutbox(page, ['Slow Barolo'])
      await page.reload()
      await page.waitForFunction((key) => localStorage.getItem(key) === null, `decanti.cellar-outbox.v1.${USER_ID}`)
      await typeWine(page, 'Slower Barolo')
      await page.locator('.wine-form-submit').click()
      await later(ms + 1500)
      assert.deepEqual([writes.arrived, await page.evaluate(() => window.unsentSeen)], [['Slow Barolo', 'Slower Barolo'], false], `${ms}ms`)
    })
  }))
}
