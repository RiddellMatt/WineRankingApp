import assert from 'node:assert/strict'
import { outbox, typeWine, watchSends, withApp } from '../check-helpers.mjs'

export const name = 'save: a photo upload that is never answered is cancelled, and the wine waits on the phone with its photo (#525)'

export const check = async () => {
  const posts = []
  const seen = (request) => void (request.method === 'POST' && posts.push([request.body].flat()[0]))
  await withApp({ account: 'pro', routes: { '/rest/v1/wines': seen } }, async (page) => {
    await page.waitForLoadState('networkidle')
    let uploads = 0
    await page.context().route('**/storage/v1/object/wine-photos/**', (route) =>
      route.request().method() === 'POST' && ++uploads === 1 ? undefined : route.fallback())
    await watchSends(page)
    await typeWine(page, 'Slow Photo')
    const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
    await page.locator('.wine-form-modal').getByRole('button', { name: /More details/ }).click()
    await page.locator('.wine-form-modal input[type=file][multiple]').setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: photo })
    await page.locator('.wine-form-modal img').first().waitFor()
    await page.locator('.wine-form-submit').click()
    await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 15_000 })
    await page.locator('.toast').filter({ hasText: 'Saved on this phone.' }).waitFor({ timeout: 2000 })
    assert.deepEqual(await page.evaluate(() => window.cancelled), ['wine-photos'])
    assert.equal(posts.length, 0, 'the given-up save went on to the wine')
    assert.deepEqual(await outbox(page), ['upsert Slow Photo'])
    await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
    assert.deepEqual([uploads, posts.length, posts[0].photo_urls.length], [2, 1, 1])
  })
}
