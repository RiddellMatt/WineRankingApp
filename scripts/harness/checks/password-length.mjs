import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { SIGN_UP, countEmail, fillEmail, savedUser, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'passwords: a new one needs 8 characters and 7 sends nothing, but a short older one still signs in (#930)'

const SEVEN = 'grapes7'
const EIGHT = 'grapes78'
const HINT = 'At least 8 characters'

export const check = async () => {
  const password = (page) => page.locator('.auth-form input[type="password"]')
  /** Submits 7 characters, which must send nothing, then 8, which must arrive as typed. */
  const needsEight = async (page, sent, stopped) => {
    assert.equal(await page.locator('.auth-field-hint').innerText(), HINT)
    await password(page).fill(SEVEN)
    await submit(page)
    await stopped()
    await page.waitForTimeout(500)
    assert.deepEqual(sent, [], '7 characters: nothing sent')
    await password(page).fill(EIGHT)
    await submit(page)
    await page.waitForFunction(() => !document.querySelector('.auth-submit')?.disabled)
    assert.deepEqual(sent, [EIGHT], '8 characters: sent')
  }
  const saysSo = (page) => page.locator('#auth-password-error', { hasText: 'Use at least 8 characters.' }).waitFor()

  // Sign-up. The answer is a sign-up waiting for its email link, which keeps the welcome screen.
  const signUps = []
  const waiting = { id: USER_ID, email: 'second@example.com', identities: [{}] }
  await withApp({ account: 'signed-out', routes: { [SIGN_UP]: ({ body }) => (signUps.push(body.password), { status: 200, body: waiting }) } }, async (page) => {
    await fillEmail(page, 'Create account')
    await needsEight(page, signUps, () => saysSo(page))
  })

  // Saving a guest by email.
  const saves = []
  const unconfirmed = { 'PUT /auth/v1/user': ({ body }) => {
    if (body.password) saves.push(body.password)
    return { status: 200, body: { id: USER_ID, email: '', new_email: body.email, is_anonymous: true } }
  } }
  await withApp({ account: 'guest', routes: unconfirmed }, async (page) => {
    await page.locator('.tabs-dock button').last().click()
    await page.getByRole('button', { name: /^Save your account/ }).first().click()
    await tap(page, 'Continue with email')
    await page.locator('[name="displayName"]').fill('Sam Vale')
    await page.locator('[name="email"]').fill('second@example.com')
    await needsEight(page, saves, () => saysSo(page))
  })

  // Choosing a new password: the browser's own check stops it.
  const resets = []
  const { session } = createBackend({ account: 'free' })
  const recovery = {
    'POST /auth/v1/verify': () => ({ status: 200, body: session() }),
    'PUT /auth/v1/user': ({ body }) => {
      if (body.password) resets.push(body.password)
      return undefined
    },
  }
  await withApp({ account: 'free', phone: 'ios', routes: recovery }, async (page) => {
    await page.evaluate(() => window.harnessPhone.fire('appUrlOpen', { url: 'com.northline.decanti://reset-password?token_hash=abc&type=recovery' }))
    await page.getByRole('heading', { name: 'Choose a new password' }).waitFor()
    await needsEight(page, resets, async () => assert.ok(await password(page).evaluate((input) => input.validity.tooShort)))
    await page.getByRole('heading', { name: 'Password saved' }).waitFor()
  })

  // Signing in with a 6 or 7 character password from before.
  for (const old of [SEVEN.slice(0, 6), SEVEN]) {
    await withApp({ account: 'signed-out', emailAccount: 'pro' }, async (page) => {
      const sent = countEmail(page)
      await fillEmail(page)
      assert.equal(await page.locator('.auth-field-hint').count(), 0, 'no length hint when signing in')
      await password(page).fill(old)
      assert.equal(await password(page).getAttribute('minlength'), null)
      await submit(page)
      await page.locator('.tabs-dock').waitFor()
      assert.equal(sent.length, 1)
      assert.ok(await savedUser(page))
    })
  }
}
