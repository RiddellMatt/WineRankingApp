import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { EMAIL_FORMS, GUEST_STAYS, LEAVE, RECONNECTING, countEmail, expectNotice, fillEmail, notice, savedCopy, savedRefreshToken, savedUser, shownCellar, skipAhead, submit, typed, withApp } from '../check-helpers.mjs'
import { loadedCellar, welcomeWithSaved } from '../settled.mjs'

export const name = 'email and a saved account, no connection: ten submits of each form send nothing, then the account opens by itself (#452)'

export const check = async () => {
  await Promise.all(EMAIL_FORMS.map((button) => withApp({ account: 'guest', emailAccount: 'pro' }, async (page) => {
    const cellar = await shownCellar(page)
    const copy = await savedCopy(page, USER_ID)
    const sent = countEmail(page)
    await welcomeWithSaved(page)
    const saved = await savedRefreshToken(page)
    await fillEmail(page, button)
    const fields = await typed(page)
    for (let i = 0; i < 10; i++) await expectNotice(page, new RegExp(`^${button}$`), RECONNECTING)
    assert.deepEqual([sent, await savedRefreshToken(page), await typed(page)], [[], saved, fields])
    assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, 'no way to give the account up without a connection')
    await page.context().setOffline(false)
    await skipAhead(page, 90_000)
    await page.locator('.toast').filter({ hasText: GUEST_STAYS }).waitFor({ timeout: 20_000 })
    await page.locator('.tabs-dock').waitFor()
    assert.deepEqual([sent, await savedUser(page)], [[], USER_ID])
    assert.deepEqual(await loadedCellar(page), cellar)
    // Their wines are still the ones on the phone (#461).
    assert.equal(await savedCopy(page, USER_ID), copy)
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.cellar-load-error').waitFor()
    assert.deepEqual(await loadedCellar(page), cellar)
  })))
  // The code step, which a saved account can only meet by coming back while it is open.
  await withApp({ account: 'signed-out', routes: { 'POST /auth/v1/recover': {} } }, async (page) => {
    await fillEmail(page, 'Send code')
    await submit(page)
    await page.getByRole('heading', { name: 'Enter the code' }).waitFor()
    const sent = countEmail(page)
    const { session } = createBackend({ account: 'guest' })
    await page.evaluate((saved) => localStorage.setItem('sb-decanti-harness-auth-token', saved), JSON.stringify({ ...session(), expires_at: 1 }))
    await page.context().setOffline(true)
    await page.locator('.reset-code-input').fill('123456')
    await page.locator('.auth-notice p').waitFor()
    assert.deepEqual([await notice(page), await page.locator('.reset-code-input').inputValue(), sent], [RECONNECTING, '123456', []])
  })
}
