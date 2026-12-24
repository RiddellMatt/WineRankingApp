import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../../src/config.ts'
import { segments, text, withApp } from '../check-helpers.mjs'

export const name = 'account: guest, free at its limits, pro'

export const check = async () => {
  await withApp({ account: 'guest' }, async (page) => {
    assert.match(await text(page), /You're using Decanti as a guest/)
    await page.locator('.tab-fab').click()
    await page.locator('.menu-scan-note').filter({ hasText: '2 free AI scans left' }).waitFor()
  })
  await withApp({ account: 'free' }, async (page) => {
    assert.deepEqual(await segments(page), [`Tried (${FREE_WINE_LIMIT})`, `Want to try (${FREE_WISHLIST_LIMIT})`])
    await page.locator('.tab-fab').click()
    await page.locator('.menu-scan').waitFor()
    // Shown only when no free AI scans are left; otherwise the page counts them.
    assert.match(await page.locator('.menu-scan').innerText(), /Upgrade for more AI menu and shelf scans/)
    await page.getByRole('button', { name: 'Type it in' }).click()
    await page.getByRole('dialog', { name: 'Your cellar is full' }).waitFor()
  })
  await withApp({ account: 'pro' }, async (page) => {
    assert.equal(await page.getByRole('button', { name: 'Stats', exact: true }).count(), 1, 'Stats is unlocked')
    assert.equal(await page.locator('.limit-banner, .cellar-summary-limit').count(), 0)
    await page.locator('.tab-fab').click()
    await page.getByRole('button', { name: 'Type it in' }).click()
    await page.locator('.wine-form-modal').waitFor()
  })
}
