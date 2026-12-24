import assert from 'node:assert/strict'
import { text, withApp } from '../check-helpers.mjs'

export const name = 'offline: cold start, navigator.onLine false, backend fails, offline UI'

export const check = async () => {
  await withApp({ offline: true }, async (page) => {
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    const reached = await page.evaluate(() => fetch('https://decanti-harness.supabase.co/auth/v1/settings').then(() => true, () => false))
    assert.equal(reached, false)
    assert.match(await text(page), /Showing the wines saved on this phone/)
    assert.equal(await page.locator('.offline-banner').count(), 0, 'said once')
    await page.locator('.wine-name').first().click()
    await page.locator('.offline-banner').waitFor()
  })
}
