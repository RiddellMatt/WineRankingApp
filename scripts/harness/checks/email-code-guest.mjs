import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { savedUser, shownCellar, submit, tap, TOKEN, typed, withApp } from '../check-helpers.mjs'

export const name = 'a guest saves by email with a code: still a guest until it is in, a card leads back to it, and the wines stay (#931)'

const guest = () => createBackend({ account: 'guest' }).session().user
const sheet = (page) => page.getByRole('dialog', { name: 'Save your account' })
const heading = (page) => sheet(page).getByRole('heading', { name: 'Enter the code' })
const card = (page) => page.locator('.guest-save-code')
const tab = (page, n) => page.locator('.tabs-dock button').nth(n).click()

async function fill(page, email) {
  await sheet(page).getByRole('button', { name: 'Continue with email' }).click()
  await sheet(page).locator('[name="displayName"]').fill('Gus')
  await sheet(page).locator('[name="email"]').fill(email)
  await sheet(page).locator('[name="password"]').fill('grapes78')
}

export const check = async () => {
  const mail = confirmEmail({ user: guest() })
  // While set, a renewal is answered with what the server had when it was asked, but only then.
  let renewal = null
  const token = async (request) => {
    const answer = mail.handle(request)
    await renewal
    return answer
  }
  await withApp({ account: 'guest', phone: 'ios', routes: { ...mail.routes, [TOKEN]: token } }, async (page) => {
    const cellar = await shownCellar(page)
    await tap(page, 'Save account')
    await fill(page, 'gsu@example.com')
    const form = await typed(page)
    await submit(page)
    await heading(page).waitFor()
    assert.doesNotMatch(await sheet(page).innerText(), /Already have an account with this email|link/)

    // Closed: the card, in the cellar and in Social, which stays closed to a guest.
    await tap(page, 'Not now')
    await sheet(page).waitFor({ state: 'detached' })
    assert.match(await card(page).innerText(), /Finish saving your account\s+Enter the code we sent to gsu@example\.com\. Until then you're still a guest: deleting Decanti or changing phones would lose your wines\.\s+Enter code/)
    assert.deepEqual(await shownCellar(page), cellar)
    await tab(page, 1)
    assert.match(await card(page).innerText(), /gsu@example\.com/)
    assert.equal(await page.locator('.friends-panel').count(), 0)
    // Closed by hand, it doesn't open by itself after a restart.
    await page.reload()
    await card(page).waitFor()
    await page.waitForTimeout(500)
    assert.equal(await sheet(page).count(), 0)

    // Mistyped: a new address with the same password. The first one's note is all the phone has now.
    await tap(page, 'Enter code')
    await heading(page).waitFor()
    await tap(page, 'Use a different email')
    assert.equal(await sheet(page).locator('[name="email"]').inputValue(), form[1])
    await sheet(page).locator('[name="displayName"]').fill('Gus')
    await sheet(page).locator('[name="email"]').fill('gus@example.com')
    await sheet(page).locator('[name="password"]').fill('grapes78')
    // Too soon after the last email: it says when, counting down, and the card stops naming the wrong address.
    mail.wait(20)
    await submit(page)
    await sheet(page).getByText('We can send one email a minute. Try again in 40 seconds.').waitFor()
    await sheet(page).getByText(/Try again in 3\d seconds\./).waitFor()
    assert.equal(await card(page).count(), 0)
    mail.minute()
    // The answer gets lost, the email doesn't: trying again leads to its code.
    mail.next['PUT user'] = 'lost'
    await submit(page)
    await sheet(page).getByText("Couldn't reach Decanti.").waitFor()
    await submit(page)
    await heading(page).waitFor()
    assert.match(await sheet(page).innerText(), /gus@example\.com/)
    assert.equal(mail.sent.length, 2)

    // Closed by the phone while the screen was open: back to it. On a slow connection the launch is still
    // renewing the guest's session when the code is in, and that answer, coming last, changes nothing.
    let answerRenewal
    renewal = new Promise((resolve) => (answerRenewal = resolve))
    const renewing = page.waitForRequest((request) => request.url().includes('grant_type=refresh_token'))
    await page.reload()
    await renewing
    await heading(page).waitFor()
    await page.locator('.reset-code-input').fill(mail.code('gus@example.com'))
    await page.locator('.toast', { hasText: 'Account saved. Your cellar is safe.' }).waitFor()
    const renewed = page.waitForResponse((response) => response.url().includes('grant_type=refresh_token'))
    answerRenewal()
    await renewed
    await page.waitForTimeout(500)
    assert.deepEqual([await sheet(page).count(), await card(page).count(), await savedUser(page)], [0, 0, USER_ID])
    assert.deepEqual(await shownCellar(page), cellar)
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('decanti.email-code.v1'), window.harnessPhone.opened]), [null, []])
    assert.equal(mail.find('gus@example.com').password, 'grapes78')
    await page.reload()
    await page.locator('.wine-list').waitFor()
    assert.equal(await card(page).count(), 0)
  })

  // An address that has an account: today's words, and the way to sign in to it.
  const taken = confirmEmail({ user: guest(), taken: { 'old@example.com': 'theirs' } })
  await withApp({ account: 'guest', routes: taken.routes }, async (page) => {
    await tap(page, 'Save account')
    await fill(page, 'old@example.com')
    await submit(page)
    await sheet(page).getByText('There is already an account with this email. Sign in instead.').waitFor()
    assert.equal(await heading(page).count(), 0)
    await tap(page, 'Already have an account? Sign in')
    assert.equal(await sheet(page).locator('[name="email"]').inputValue(), 'old@example.com')
  })
}
