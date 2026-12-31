import assert from 'node:assert/strict'
import { confirmEmail } from '../confirmEmail.mjs'
import { fillEmail, later, savedUser, signOut, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'a sign-up code entered when the app no longer has the password: one is chosen before the app opens (#931)'

const EMAIL = 'second@example.com'
const code = (page) => page.getByRole('heading', { name: 'Enter the code' })
const choose = (page) => page.getByRole('heading', { name: 'Set your password' })
const WHY = 'Your email is confirmed. Enter a password to finish. The one you just chose is fine.'

const enter = (page, digits) => page.locator('.reset-code-input').fill(digits)
const reset = (page) => page.getByRole('heading', { name: 'Choose a new password' })
const failed = { status: 500, body: { code: 'unexpected_failure', message: 'Database error' } }

/** Signed up twice: before this with 'secret-one', and in the app with 'not-a-secret'. */
async function signUp(page, mail) {
  mail.handle({ method: 'POST', url: 'https://x.test/auth/v1/signup', headers: {}, body: { email: EMAIL, password: 'secret-one' } })
  mail.minute()
  await fillEmail(page, 'Create account')
  await submit(page)
  await code(page).waitFor()
}

async function assertAsked(page, heading = choose) {
  await heading(page).waitFor()
  assert.equal(await page.getByText(WHY).count(), heading === choose ? 1 : 0)
  assert.deepEqual([await page.locator('.tabs-dock').count(), await page.getByRole('button', { name: 'Skip for now' }).count()], [0, 0])
  assert.match(await page.locator('.auth-commit').innerText(), /For second@example\.com/)
}

/** Chooses one, then signs out and in: only that one opens the account. */
async function chooseAndCheck(page) {
  await page.locator('.auth-form input').fill('grapes-789')
  await tap(page, 'Save password')
  await page.getByRole('heading', { name: 'Password saved' }).waitFor()
  await tap(page, 'Continue to Decanti')
  await page.locator('.tabs-dock').waitFor()
  await signInAgain(page, 'grapes-789')
}

async function signInAgain(page, right) {
  await signOut(page)
  await page.locator('.auth-choices').waitFor()
  await fillEmail(page)
  for (const password of ['secret-one', 'not-a-secret', 'grapes-789'].filter((one) => one !== right)) {
    await page.locator('[name="password"]').fill(password)
    await submit(page)
    await page.getByText("That email and password don't match.").waitFor()
  }
  await page.locator('[name="password"]').fill(right)
  await submit(page)
  // Straight in: a password typed by the person asks for nothing.
  await page.locator('.tabs-dock').waitFor()
}

export const check = async () => {
  const open = (mail, run) => withApp({ account: 'signed-out', phone: 'ios', routes: mail.routes }, run)

  const closed = confirmEmail()
  await open(closed, async (page) => {
    await signUp(page, closed)
    await page.reload()
    await code(page).waitFor()
    await enter(page, closed.code(EMAIL))
    await assertAsked(page)
    // Closed there, with and without a connection: still asked.
    await page.reload()
    await assertAsked(page)
    // Signing out leaves it. The account asks again after a reset.
    await tap(page, 'Sign out')
    await page.locator('.auth-choices').waitFor()
    assert.equal(await savedUser(page).catch(() => null), null)
    await fillEmail(page, 'Send code')
    await submit(page)
    await code(page).waitFor()
    await enter(page, closed.code(EMAIL))
    await assertAsked(page, reset)
    await page.context().setOffline(true)
    await page.locator('.auth-form input').fill('grapes-789')
    await tap(page, 'Save password')
    await page.locator('.auth-form .form-error').waitFor()
    await page.context().setOffline(false)
    await later(6000)
    await chooseAndCheck(page)
  })

  // The app has the password, but it can't be set.
  const refused = confirmEmail()
  let refuse = true
  const put = refused.routes['PUT /auth/v1/user']
  refused.routes['PUT /auth/v1/user'] = (request) => (refuse ? failed : put(request))
  await open(refused, async (page) => {
    await signUp(page, refused)
    await enter(page, refused.code(EMAIL))
    await assertAsked(page)
    refuse = false
    await chooseAndCheck(page)
  })

  // A save the server never answers: it says so, and "Sign out" works meanwhile.
  const stuck = confirmEmail()
  const answered = stuck.routes['PUT /auth/v1/user']
  let silent = false
  stuck.routes['PUT /auth/v1/user'] = (request) => (silent ? new Promise(() => {}) : answered(request))
  await open(stuck, async (page) => {
    await signUp(page, stuck)
    await page.reload()
    await code(page).waitFor()
    await enter(page, stuck.code(EMAIL))
    await assertAsked(page)
    silent = true
    await page.locator('.auth-form input').fill('grapes-789')
    await tap(page, 'Save password')
    await page.locator('.auth-form .form-error', { hasText: "Couldn't reach Decanti" }).waitFor({ timeout: 12_000 })
    await tap(page, 'Save password')
    await page.getByRole('button', { name: 'Please wait…' }).waitFor()
    await tap(page, 'Sign out')
    await page.locator('.auth-choices').waitFor()
  })

  // The code was accepted and the answer got lost: another comes, and the typed password is the one.
  const lost = confirmEmail()
  await open(lost, async (page) => {
    await signUp(page, lost)
    lost.next['POST verify'] = 'lost'
    await enter(page, lost.code(EMAIL))
    await page.locator('#auth-code-error', { hasText: "Couldn't reach Decanti" }).waitFor()
    await tap(page, 'Try again')
    await page.getByText('A new code is on its way.').waitFor()
    assert.equal(await page.locator('.reset-code-input').inputValue(), '')
    await enter(page, lost.code(EMAIL))
    await page.locator('.tabs-dock').waitFor()
    await signInAgain(page, 'not-a-secret')
  })
}
