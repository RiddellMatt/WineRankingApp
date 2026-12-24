import assert from 'node:assert/strict'
import { later, outbox, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'save: the form closes once the wine is in the account, whatever the reads after it do (#525)'

export const check = async () => {
  await Promise.all(['profile', 'invite check'].map(async (stuck) => {
    let hung = false
    let asked = 0
    const hang = () => (hung ? (asked++, new Promise(() => {})) : undefined)
    const routes = stuck === 'profile' ? { 'GET /rest/v1/profiles': hang } : { '/rest/v1/rpc/retry_referral_qualification': hang }
    await withApp({ account: 'pro', routes }, async (page) => {
      await page.waitForLoadState('networkidle')
      await typeWine(page, 'Rated Bottle')
      await page.getByRole('slider', { name: /Enjoyment/ }).press('End')
      hung = true
      await page.locator('.wine-form-submit').click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 5000 })
      await later(500)
      assert.ok(asked > 0, `${stuck}: never asked`)
      assert.deepEqual(await outbox(page), [], stuck)
    })
  }))
}
