import assert from 'node:assert/strict'
import { showToast } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'toast: a real app toast, held until dismissed'

export const check = async () => {
  await withApp({}, async (page) => {
    await showToast(page)
    // The app hides a toast after 4.5s; the harness holds it so a slow check still sees it.
    await page.waitForTimeout(5000)
    assert.ok(await page.locator('.toast-info').isVisible())
    await page.locator('.toast-dismiss').click()
    await page.locator('.toast').waitFor({ state: 'detached' })
  })
}
