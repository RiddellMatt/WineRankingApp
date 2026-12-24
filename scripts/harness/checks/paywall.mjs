import assert from 'node:assert/strict'
import { PRO_CONFIG } from '../../../src/config.ts'
import { assertClearOfTabBar, openPaywall } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'paywall: plans, prices, button, terms and Restore; Buy and Restore show an error, or ask a guest to save the account'

export const check = async () => {
  for (const button of ['Save your account to continue', 'Restore purchases']) {
    await withApp({ account: 'guest' }, async (page) => {
      await openPaywall(page)
      await page.locator('.pro-paywall').getByRole('button', { name: button }).click()
      await page.getByRole('heading', { name: 'Save your account' }).waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('decanti.pro.v1')), null, 'still not Pro')
    })
  }
  await withApp({ account: 'pro' }, async (page) => assert.rejects(openPaywall(page), /Pro accounts never see it/))
  // Offline the cellar still shows its wines, so the way to the sheet is there too (#429).
  await withApp({ account: 'free', offline: true }, openPaywall)
  await withApp({ account: 'free', tabBar: 'ios' }, async (page) => {
    await openPaywall(page)
    const sheet = page.locator('.pro-paywall')
    const shown = await sheet.innerText()
    for (const part of ['Yearly', 'Monthly', PRO_CONFIG.annualPriceLabel, PRO_CONFIG.monthlyPriceLabel, 'auto-renews until you cancel']) assert.ok(shown.includes(part), part)
    assert.doesNotMatch(shown, /unavailable/)
    await assertClearOfTabBar(sheet.getByRole('button', { name: 'Continue with yearly' }))
    await assertClearOfTabBar(sheet.getByRole('button', { name: 'Restore purchases' }))
    await sheet.getByRole('button', { name: 'Continue with yearly' }).click()
    assert.equal(await sheet.locator('.form-error').innerText(), 'Purchases are unavailable in this build.')
    await sheet.getByRole('button', { name: 'Restore purchases' }).click()
    await sheet.locator('.form-error').filter({ hasText: 'not configured' }).waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('decanti.pro.v1')), null, 'still not Pro')
  })
}
