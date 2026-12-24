import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { deleteWine, fillEmail, later, outbox, recordData, reopenLater, savedCopy, savedUser, signOut, submit, tab, text, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'signing out offline: asks first when changes wait, sticks after a relaunch and a reconnect, and the next person sees none of it (#452 B18, B19)'

export const check = async () => {
  await Promise.all([0, 1, 2].map((changes) => withApp({ account: 'free', emailAccount: 'signed-out' }, async (page) => {
    await reopenLater(page)
    for (const name of ['Whispering Angel', 'Catena Malbec'].slice(0, changes)) await deleteWine(page, name)
    await signOut(page)
    const dialog = page.getByRole('alertdialog')
    if (changes) {
      await dialog.waitFor()
      assert.ok((await dialog.innerText()).includes(changes === 1
        ? "1 change hasn't reached your account. It stays on this phone until you sign in to it again."
        : "2 changes haven't reached your account. They stay on this phone until you sign in to it again."))
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await savedUser(page), USER_ID)
      await page.getByRole('button', { name: 'Sign out' }).click()
      await dialog.getByRole('button', { name: 'Sign out' }).click()
    }
    await page.locator('.auth-choices').waitFor({ timeout: 4000 })
    await later(300)
    assert.equal(await page.locator('.toast').count(), 0, 'no message about the account that was left')
    await page.reload()
    await page.locator('.auth-choices').waitFor()
    await page.context().setOffline(false)
    await later(7000)
    assert.ok(await page.locator('.auth-choices').isVisible(), 'the account does not come back')
    assert.equal((await outbox(page)).length, changes, 'kept for its own account')
    const sent = recordData(page)
    await fillEmail(page)
    await submit(page)
    await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
    await later(2500)
    assert.deepEqual([whatOf(sent).filter((what) => what.startsWith('DELETE')), await savedCopy(page, SECOND_USER_ID)], [[], '[]'])
    assert.doesNotMatch(await text(page), /Barolo|Bring your wines/)
  })))
  await withApp({ account: 'guest' }, async (page) => {
    await reopenLater(page)
    await tab(page, 'More')
    await later(500)
    assert.equal(await page.getByRole('button', { name: 'Sign out' }).count(), 0, 'hidden for a guest')
  })
}
