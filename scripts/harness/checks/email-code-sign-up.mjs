import assert from 'node:assert/strict'
import { confirmEmail } from '../confirmEmail.mjs'
import { fillEmail, signOut, skipAhead, submit, tap, typed, withApp } from '../check-helpers.mjs'

export const name = 'email sign-up with a code: wrong, offline, a new address, a restart, an address with an account, and in (#931)'

const EMAIL = 'second@example.com'
const heading = (page) => page.getByRole('heading', { name: 'Enter the code' })
const boxes = (page) => page.locator('.reset-code-input')
const enter = (page, code) => boxes(page).fill(code)

export const check = async () => {
  const mail = confirmEmail()
  await withApp({ account: 'signed-out', phone: 'ios', routes: mail.routes }, async (page) => {
    await fillEmail(page, 'Create account')
    // A send that fails leaves everything typed.
    mail.next['POST signup'] = { status: 500, body: { code: 'unexpected_failure', message: 'Error sending confirmation email' } }
    const form = await typed(page)
    await submit(page)
    await page.getByText("We couldn't send the email right now.").waitFor()
    assert.deepEqual(await typed(page), form)

    await submit(page)
    await heading(page).waitFor()
    const words = await page.locator('.auth-commit').innerText()
    assert.match(words, /We emailed a 6-digit code to second@example\.com\. It can take a minute; check spam too\./)
    assert.match(words, /Already have an account with this email\? No code is sent: sign in, or use Apple or Google\./)
    assert.doesNotMatch(words, /link/i)

    // Wrong: said, and the boxes are empty again.
    await enter(page, '000000')
    await page.getByText("That code didn't work. Check the digits, or send a new code.").waitFor()
    assert.equal(await boxes(page).inputValue(), '')

    // No connection: the digits stay, and there is a button to try them again.
    await page.context().setOffline(true)
    await enter(page, mail.code(EMAIL))
    await page.locator('#auth-code-error', { hasText: "Couldn't reach Decanti" }).waitFor()
    assert.equal(await boxes(page).inputValue(), mail.code(EMAIL))
    await page.context().setOffline(false)

    mail.next['POST verify'] = { status: 503, body: {} }
    await tap(page, 'Try again')
    await page.locator('#auth-code-error', { hasText: "That didn't work. Try again in a moment." }).waitFor()
    assert.equal(await boxes(page).inputValue(), mail.code(EMAIL))

    // Another address, with what was typed still there, then the code screen for that one.
    await tap(page, 'Use a different email')
    assert.deepEqual(await typed(page), form)
    await page.locator('[name="email"]').fill('ann@example.com')
    await submit(page)
    await heading(page).waitFor()

    // The app is closed while they are in Mail: the address is kept, the password isn't.
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), /not-a-secret/)
    await page.reload()
    await heading(page).waitFor()
    assert.match(await page.locator('.auth-commit').innerText(), /ann@example\.com/)

    // A new code once a minute, and the old one stops working.
    const resend = page.locator('.auth-code-resend')
    assert.ok(await resend.isDisabled())
    await skipAhead(page, 61_000)
    mail.minute()
    await page.locator('.auth-code-resend:not([disabled])').click()
    await page.getByText('A new code is on its way.').waitFor()
    assert.ok(await resend.isDisabled())
    assert.equal(mail.sent.length, 3)

    await enter(page, mail.code('ann@example.com'))
    // The app was closed, so it no longer has the password (email-code-choose-password).
    await page.locator('.auth-form input').fill('not-a-secret')
    await tap(page, 'Save password')
    await tap(page, 'Continue to Decanti')
    await page.locator('.tabs-dock').waitFor()
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('decanti.email-code.v1'), window.harnessPhone.opened]), [null, []], 'in, without a browser')
    assert.equal(mail.find('ann@example.com').user.email, 'ann@example.com')
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    // That password works.
    await fillEmail(page)
    await page.locator('[name="email"]').fill('ann@example.com')
    await submit(page)
    await page.locator('.tabs-dock').waitFor()
  })

  // The way out after a restart, and signing in before the address is confirmed.
  const waiting = confirmEmail()
  await withApp({ account: 'signed-out', routes: waiting.routes }, async (page) => {
    await fillEmail(page, 'Create account')
    await submit(page)
    await heading(page).waitFor()
    await page.reload()
    await heading(page).waitFor()
    await tap(page, 'Back')
    await page.locator('.auth-choices').waitFor()
    await page.reload()
    await page.locator('.auth-choices').waitFor()
    await fillEmail(page)
    await submit(page)
    await heading(page).waitFor()
    assert.match(await page.locator('.auth-reset-intro').innerText(), /Confirm your email first\. Send yourself a code and enter it here\./)
    waiting.minute()
    await tap(page, 'Send a new code')
    await page.getByText(/We emailed a 6-digit code to second/).waitFor()
    await enter(page, waiting.code(EMAIL))
    await page.locator('.tabs-dock').waitFor()
  })

  // An address with an account: the very same screen, so it doesn't say so.
  const screens = []
  for (const taken of [{}, { [EMAIL]: 'theirs' }]) {
    const server = confirmEmail({ taken })
    await withApp({ account: 'signed-out', routes: server.routes }, async (page) => {
      await fillEmail(page, 'Create account')
      await submit(page)
      await heading(page).waitFor()
      screens.push((await page.locator('.auth-screen').innerText()).replace(/\d+s/, ''))
      assert.equal(server.sent.length, taken[EMAIL] ? 0 : 1)
    })
  }
  assert.equal(screens[0], screens[1])
}
