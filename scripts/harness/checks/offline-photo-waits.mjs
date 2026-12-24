import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { later, outbox, recordData, reopenLater, saveWine, typeWine, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'a wine with a photo added offline: waits while the photo store is busy, and is there once it answers (#452, fix round 1)'

export const check = async () => {
  const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await Promise.all(Object.entries({ 503: { status: 503, body: { statusCode: '503', message: 'Service Unavailable' } }, 429: { status: 429, body: { statusCode: '429', message: 'Too many requests' } }, dropped: null }).map(async ([name, answer]) => {
    let busy = true
    await withApp({ account: 'pro' }, async (page) => {
      await page.context().route('**/storage/v1/object/wine-photos/**', (route) => {
        if (!busy || route.request().method() === 'OPTIONS') return route.fallback()
        return answer ? route.fulfill({ status: answer.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(answer.body) }) : route.abort('failed')
      })
      await reopenLater(page)
      await typeWine(page, 'Dinner Barolo')
      await saveWine(page)
      await page.evaluate(([key, photo]) => {
        const [entry] = JSON.parse(localStorage.getItem(key))
        entry.wine.photos = [photo]
        localStorage.setItem(key, JSON.stringify([entry]))
      }, [`decanti.cellar-outbox.v1.${USER_ID}`, PHOTO])
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      const sent = recordData(page)
      const asked = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/wine-photos/'), { timeout: 60_000 })
      await page.context().setOffline(false)
      await asked
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 30_000 })
      await later(3000)
      assert.deepEqual([await outbox(page), whatOf(sent).filter((what) => what === 'POST /rest/v1/wines')], [['upsert Dinner Barolo'], []], name)
      assert.equal(await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).count(), 1, `${name}: still on screen`)
      busy = false
      await page.reload()
      await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).waitFor()
      await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length === 0, `decanti.cellar-outbox.v1.${USER_ID}`, { timeout: 20_000 })
      await page.reload()
      await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).waitFor()
    })
  }))
}
