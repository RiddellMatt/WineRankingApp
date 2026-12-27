import assert from 'node:assert/strict'
import { openPaywall } from '../index.mjs'
import { holdStoreChecks, isPro, later, planServer, scanCard, scanMenuPhoto, tap, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'pro: a restore, a scan or a save the server answers "not Pro" shows the way to link it; a linked or invited member and a free account see what they always did (#603, criteria 8 and 9)'

const LINE = /Your account doesn't have Pro yet/
const REFUSED = { status: 403, body: { error: 'No free scans left.', code: 'pro_required', remaining: 0 } }
const subscription = async (page) => {
  await page.locator('.tabs-dock button').filter({ hasText: 'More' }).first().evaluate((button) => button.click())
  await page.getByRole('button', { name: /^Manage subscription/ }).first().click()
  await page.locator('#subscription').waitFor()
  await later(300)
  return page.locator('#subscription').innerText()
}

export const check = async () => {
  // Restored from the Pro sheet: the note shows over the screen behind it.
  const free = planServer('free')
  await withApp({ account: 'free', store: true, routes: free.routes }, async (page) => {
    const before = await subscription(page)
    assert.match(before, /Free plan/)
    assert.doesNotMatch(before, LINE)
    await page.locator('.tabs-dock button').filter({ hasText: 'Cellar' }).first().evaluate((button) => button.click())
    await openPaywall(page)
    await tap(page, 'Restore purchases')
    await page.locator('.toast').getByText(/couldn't link it to your account yet\. See More > Subscription\.$/).waitFor()
    await isPro(page)
    assert.match(await subscription(page), LINE)
  })

  // The profile said paid, then a scan or a save is refused.
  for (const refusal of ['scan', 'save']) {
    const paid = planServer('pro')
    const routes = {
      ...paid.routes,
      'POST /functions/v1/scan-menu': () => REFUSED,
      ...(refusal === 'save' && { 'POST /rest/v1/wines': () => ({ status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }) }),
    }
    await withApp({ account: 'pro', store: true, routes }, async (page) => {
      const store = await holdStoreChecks(page)
      await isPro(page)
      const linked = await subscription(page)
      assert.match(linked, /Billed through /)
      assert.doesNotMatch(linked, LINE)
      if (refusal === 'scan') {
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
      } else {
        await typeWine(page, 'One More')
        await page.locator('.wine-form-submit').click()
        await page.getByText("Couldn't save that. Please try again.", { exact: true }).waitFor()
        await page.locator('.wine-form-modal .modal-header').getByRole('button').first().click()
        await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
      }
      assert.match(await subscription(page), LINE, refusal)
      // Still not linked: the store's word keeps Pro on, whatever later reads say.
      paid.set({ is_pro: false })
      await page.getByRole('button', { name: 'Try linking again' }).click()
      await store.asked(1)
      store.answer(1, 'unconfirmed')
      await page.getByText('Still not linked. Try again later, or email support.').waitFor()
      await isPro(page)
    })
  }

  // Pro from invites only: nothing was bought, so there is nothing to link.
  const invited = planServer('free')
  invited.set({ pro_until: '2099-01-01T00:00:00Z' })
  await withApp({ account: 'free', store: true, routes: { ...invited.routes, 'POST /functions/v1/scan-menu': () => REFUSED } }, async (page) => {
    await isPro(page)
    await scanMenuPhoto(page, 'menu')
    await scanCard(page).waitFor()
    assert.doesNotMatch(await subscription(page), LINE)
  })
}
