import assert from 'node:assert/strict'
import { askedAt, later, openEditProfile, rankingQuestion, withSilentStore } from '../check-helpers.mjs'

export const name = 'launch limit: the ranking question doesn\'t open over a half-typed account deletion (#564 gap 3)'

export const check = async () => {
  await Promise.all(['free', 'member'].map((who) => withSilentStore(who, {}, async (page, store, server) => {
    server.set({ ranking_preference: null })
    await page.reload()
    const asked = await askedAt(store, 1)
    await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DEL')
    await later(asked + 8000 - Date.now())
    assert.equal(await rankingQuestion(page).count(), 0, who)
    assert.equal(await page.getByLabel('Type DELETE to confirm').inputValue(), 'DEL', who)
    // Put away, it is asked as before.
    await page.locator('.account-delete-form').getByRole('button', { name: 'Cancel' }).click()
    await rankingQuestion(page).waitFor({ timeout: 4000 })
  })))
}
