import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { finishSignIn } from '../index.mjs'
import { fillEmail, savedUser, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'waiting for an email code, then Google instead: a guest is saved and the card goes, a sign-up is dropped (#931)'

const heading = (page) => page.getByRole('heading', { name: 'Enter the code' })
/** From here Supabase's usual answers do: the person has a Google login. */
const only = (mail, ...kinds) => Object.fromEntries(kinds.map((kind) => [kind, mail.routes[kind]]))
const kept = (page) => page.evaluate(() => localStorage.getItem('decanti.email-code.v1'))

export const check = async () => {
  const mail = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
  await withApp({ account: 'guest', phone: 'ios', routes: only(mail, 'PUT /auth/v1/user') }, async (page) => {
    await tap(page, 'Save account')
    await tap(page, 'Continue with email')
    await page.locator('[name="displayName"]').fill('Gus')
    await page.locator('[name="email"]').fill('gus@example.com')
    await page.locator('[name="password"]').fill('grapes78')
    await submit(page)
    await heading(page).waitFor()
    await tap(page, 'Use a different email')
    await tap(page, 'Continue with Google')
    await page.waitForFunction(() => window.harnessPhone.browserOpen)
    await finishSignIn(page)
    await page.locator('.toast', { hasText: 'Account saved.' }).waitFor()
    assert.deepEqual([await page.locator('.guest-save-code').count(), await savedUser(page), await kept(page)], [0, USER_ID, null])
  })

  const signUp = confirmEmail()
  await withApp({ account: 'signed-out', emailAccount: 'pro', phone: 'ios', routes: only(signUp, 'POST /auth/v1/signup') }, async (page) => {
    await fillEmail(page, 'Create account')
    await submit(page)
    await heading(page).waitFor()
    await tap(page, 'Use a different email')
    await tap(page, 'Continue with Google')
    await page.waitForFunction(() => window.harnessPhone.browserOpen)
    await finishSignIn(page)
    await page.locator('.tabs-dock').waitFor()
    assert.equal(await kept(page), null)
  })
}
