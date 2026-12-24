import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { DOWN, isPro, later, planServer, relaunch, savedPlan, tap, withApp } from '../check-helpers.mjs'

export const name = 'plan: a promo code holds when the reload after it fails; saving a name keeps invite Pro (#462)'

export const check = async () => {
  const settings = async (page, section) => {
    await page.locator('.tabs-dock button').last().click()
    await page.getByRole('button', { name: section }).first().click()
  }
  const free = planServer('free')
  free.routes['POST /functions/v1/redeem-pro'] = () => {
    free.down = DOWN
    return { status: 200, body: { ok: true } }
  }
  await withApp({ account: 'free', routes: free.routes }, async (page) => {
    await settings(page, /Decanti Pro|Subscription/)
    await tap(page, 'Promo code')
    await page.getByLabel('Promo code').fill('HARNESS')
    await tap(page, 'Redeem')
    await page.getByText('Pro unlocked on your account.').waitFor()
    await isPro(page)
    assert.equal((await savedPlan(page)).plan.accountId, USER_ID)
    await relaunch(page, "Couldn't reach your account.")
    await isPro(page)
  })
  const invited = planServer('pro')
  invited.set({ is_pro: false, pro_until: new Date(NOW + 10 * 86_400_000).toISOString() })
  await withApp({ account: 'pro', routes: invited.routes }, async (page) => {
    const saveName = async (name) => {
      await page.getByLabel('Display name').fill(name)
      await page.locator('.account-profile-form button[type="submit"]').click()
      await page.getByText('Display name saved.').waitFor()
    }
    await isPro(page)
    await settings(page, /Edit profile|Account/)
    await saveName('Harper N')
    await later(1000)
    await isPro(page)
    assert.equal((await savedPlan(page)).plan.paid, false)
    // The month ended: the read after the next save says so.
    invited.set({ pro_until: new Date(NOW - 86_400_000).toISOString() })
    await saveName('Harper')
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
  })
}
