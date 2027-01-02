import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { savedUser, shownCellar, submit, tap, withApp } from '../check-helpers.mjs'

export const name = "a guest's code is checked against their own request first (#1136), an accepted one only ever saves the guest who is on this phone, and each message leads to a way that works (#1081)"

export const check = async () => {
  const mail = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
  await withApp({ account: 'guest', phone: 'ios', routes: mail.routes }, async (page) => {
    const sheet = page.getByRole('dialog', { name: 'Save your account' })
    const cellar = await shownCellar(page)
    await tap(page, 'Save account')
    await sheet.getByRole('button', { name: 'Continue with email' }).click()
    await sheet.locator('[name="displayName"]').fill('Gus')
    await sheet.locator('[name="email"]').fill('gus@example.com')
    await sheet.locator('[name="password"]').fill('grapes78')
    await submit(page)
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()

    assert.equal(mail.otherAccount('other', 'gus@example.com', 'grapes79').status, 200)
    // Checked against the guest's own request first: not sent, and the boxes are ready for the right one.
    const code = sheet.locator('.reset-code-input')
    await code.fill(mail.code('gus@example.com'))
    await sheet.getByText("That code didn't work. Check the digits, or send a new code.").waitFor()
    assert.deepEqual([await code.inputValue(), mail.asked.filter(({ what }) => what === 'POST verify').length, await savedUser(page)], ['', 0, USER_ID])
    // No answer to the check: not sent either, and the digits stay.
    mail.next['POST rpc/is_my_email_code'] = null
    await code.fill(mail.find(USER_ID).code.digits)
    await sheet.getByText("Couldn't reach Decanti. Check your connection and try again.").waitFor()
    assert.deepEqual([await code.inputValue(), mail.asked.filter(({ what }) => what === 'POST verify').length], [mail.find(USER_ID).code.digits, 0])

    // An accepted code is looked at too (#1081).
    mail.next['POST rpc/is_my_email_code'] = { status: 200, body: true }
    await code.fill(mail.code('gus@example.com'))
    await sheet.getByText("That code didn't save your account. Your wines are still here. Use a different email to save them.").waitFor()
    // No code can help now, so neither the boxes nor another code is offered, and the keyboard closes.
    assert.equal(await sheet.locator('.reset-code-input').count(), 0)
    assert.equal(await sheet.getByRole('button', { name: /Send a new code|Try again/ }).count(), 0)
    assert.equal(await sheet.locator('[aria-live="polite"] #auth-code-error').count(), 1, 'the message is announced')
    const other = sheet.getByRole('button', { name: 'Use a different email' })
    assert.deepEqual([await other.count(), await other.evaluate((el) => [el === document.activeElement, el.classList.contains('primary')])], [1, [true, true]])
    assert.equal(await savedUser(page), USER_ID)
    assert.equal(mail.find('other').password, 'grapes79')

    await other.click()
    const field = sheet.locator('[name="email"]')
    assert.deepEqual([await field.inputValue(), await sheet.locator('[name="password"]').inputValue()], ['', ''])
    assert.ok(await field.evaluate((el) => el === document.activeElement), 'ready to type in')
    await field.fill('gus@work.example')
    await sheet.locator('[name="password"]').fill('grapes78')
    mail.minute()
    await submit(page)
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    await sheet.locator('.reset-code-input').fill(mail.code('gus@work.example'))
    await page.locator('.toast', { hasText: 'Account saved. Your cellar is safe.' }).waitFor()
    assert.deepEqual([await savedUser(page), await shownCellar(page), mail.find('gus@work.example').user.id], [USER_ID, cellar, USER_ID])
  })
}
