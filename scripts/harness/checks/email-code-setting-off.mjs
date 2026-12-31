import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { fillEmail, savedUser, shownCellar, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'with "Confirm email" off, sign-up signs in and a guest is saved at once, with one request and no code screen (#931)'

/** Notes the code screen or its card if either ever shows, however briefly. */
const watch = (page) => page.evaluate(() => {
  window.codeSeen = false
  new MutationObserver(() => {
    if (document.querySelector('.auth-code-form, .guest-save-code')) window.codeSeen = true
  }).observe(document, { subtree: true, childList: true })
})
const nothing = async (page) => assert.deepEqual(await page.evaluate(() => [window.codeSeen, localStorage.getItem('decanti.email-code.v1')]), [false, null])
/** What was asked for, without renewing the session and reading the user. */
const changes = (mail) => mail.asked.map(({ what }) => what).filter((what) => what !== 'POST token' && what !== 'GET user')

export const check = async () => {
  const mail = confirmEmail({ on: false })
  await withApp({ account: 'signed-out', routes: mail.routes }, async (page) => {
    await watch(page)
    await fillEmail(page, 'Create account')
    await submit(page)
    await page.locator('.tabs-dock').waitFor()
    await page.waitForTimeout(500)
    await nothing(page)
    assert.deepEqual([changes(mail), mail.sent], [['POST signup'], []])
  })

  const saving = confirmEmail({ on: false, user: createBackend({ account: 'guest' }).session().user })
  await withApp({ account: 'guest', routes: saving.routes }, async (page) => {
    const cellar = await shownCellar(page)
    await watch(page)
    await tap(page, 'Save account')
    await tap(page, 'Continue with email')
    await page.locator('[name="displayName"]').fill('Gus')
    await page.locator('[name="email"]').fill('gus@example.com')
    await page.locator('[name="password"]').fill('grapes78')
    await submit(page)
    await page.locator('.toast', { hasText: 'Account saved. Your cellar is safe.' }).waitFor()
    await page.waitForTimeout(500)
    await nothing(page)
    assert.deepEqual([changes(saving), saving.sent], [['PUT user'], []])
    assert.equal(await savedUser(page), USER_ID)
    assert.deepEqual(await shownCellar(page), cellar)
  })
}
