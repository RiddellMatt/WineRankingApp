import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { SIGN_UP, WAYS_IN, countSignIns, later, notice, tap, withApp } from '../check-helpers.mjs'

export const name = 'way in, repeated taps: "Connecting…", everything disabled, one sign-up (#428)'

export const check = async () => {
  const { session } = createBackend({ account: 'signed-out' })
  await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => later(1500).then(() => ({ status: 200, body: session() })) } }, async (page) => {
    const sent = countSignIns(page)
    await page.evaluate(() => { for (let i = 0; i < 10; i++) document.querySelector('.auth-guest').click() })
    await later(700)
    assert.deepEqual(sent, ['/auth/v1/signup'], 'the sign-up is on its way')
    assert.deepEqual(await page.locator('.auth-commit button').allInnerTexts(), ['Continue with Apple', 'Continue with Google', 'Continue with email', 'Connecting…'])
    assert.equal(await page.locator('.auth-commit button:not(:disabled)').count(), 0)
    await page.evaluate(() => { for (const button of document.querySelectorAll('.auth-commit button')) button.click() })
    await page.locator('.tabs-dock').waitFor()
    assert.deepEqual(sent, ['/auth/v1/signup'])
  })
  const failures = [
    [{ status: 500, body: { message: 'Database error creating anonymous user' } }, "That didn't work. Try again in a moment."],
    [{ status: 422, body: { code: 'anonymous_provider_disabled', message: 'Anonymous sign-ins are disabled' } }, "Trying Decanti without an account isn't available right now. Sign in or create an account to continue."],
  ]
  for (const [answer, words] of failures) {
    await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => answer } }, async (page) => {
      await tap(page, WAYS_IN[2])
      await page.locator('.form-error').waitFor()
      assert.equal(await page.locator('.form-error').innerText(), words)
      assert.equal(await page.locator('.auth-commit button:disabled').count(), 0)
    })
  }
  // The check passed but the sign-up got no answer: said plainly, and rechecks don't take it away.
  await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => null } }, async (page) => {
    await tap(page, WAYS_IN[2])
    await page.locator('.form-error').waitFor()
    await later(6500)
    assert.equal(await page.locator('.form-error').innerText(), "That didn't work. Try again in a moment.")
    assert.equal(await notice(page), '')
  })
}
