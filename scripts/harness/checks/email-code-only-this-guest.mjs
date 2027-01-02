import assert from 'node:assert/strict'
import { createBackend, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { savedUser, shownCellar, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'an accepted code only ever saves the guest who is on this phone, and the message leads to a way that works (#1081)'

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
    await sheet.locator('.reset-code-input').fill(mail.code('gus@example.com'))
    await sheet.getByText("That code didn't save your account. Your wines are still here. Use a different email to save them.").waitFor()
    // That code can't be used again, so nothing offers to.
    assert.equal(await sheet.locator('.reset-code-input').inputValue(), '')
    assert.equal(await sheet.getByRole('button', { name: 'Try again' }).count(), 0)
    assert.equal(await savedUser(page), USER_ID)
    assert.equal(mail.find('other').password, 'grapes79')

    await tap(page, 'Use a different email')
    await sheet.locator('[name="email"]').fill('gus@work.example')
    mail.minute()
    await submit(page)
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    await sheet.locator('.reset-code-input').fill(mail.code('gus@work.example'))
    await page.locator('.toast', { hasText: 'Account saved. Your cellar is safe.' }).waitFor()
    assert.deepEqual([await savedUser(page), await shownCellar(page), mail.find('gus@work.example').user.id], [USER_ID, cellar, USER_ID])
  })
}
