import assert from 'node:assert/strict'
import { GOOGLE, PROFILES, holdStoreChecks, later, openEditProfile, openSaveSheet, refuseLogin, startSignIn, tap, withApp } from '../check-helpers.mjs'
import { finishSignIn } from '../index.mjs'

export const name = 'launch limit: a guest who signs in to an existing account never sees or saves the guest\'s name as that account\'s (#564 gap 3, criterion 3)'

export const check = async () => {
  await withApp({ account: 'guest', emailAccount: 'free', phone: 'ios', store: true }, async (page) => {
    // The existing account's store check never answers, so the guest's profile is what the app still holds.
    await page.waitForLoadState('networkidle')
    const store = await holdStoreChecks(page)
    const saves = []
    page.on('request', (request) => request.method() === 'PATCH' && request.url().includes(PROFILES) && saves.push(request.postData()))
    await openSaveSheet(page)
    await startSignIn(page, GOOGLE)
    const signInTitle = await refuseLogin(page, GOOGLE)
    await startSignIn(page, signInTitle)
    await finishSignIn(page)
    await page.getByText('Bring your wines with you?').waitFor({ timeout: 8000 })
    // This account is full (#897).
    await tap(page, 'Keep for later')
    await store.asked(1)
    const name = await openEditProfile(page)
    const save = page.getByRole('button', { name: 'Save name' })
    assert.deepEqual([await name.inputValue(), await save.isDisabled()], ['', true])
    assert.doesNotMatch(await page.locator('.account-hero').innerText(), /Guest/)
    await save.click({ force: true })
    await later(500)
    assert.deepEqual(saves, [])
    await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Sam Vale', null, { timeout: 8000 })
    assert.ok(await save.isEnabled())
  })
}
