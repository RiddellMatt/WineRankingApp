import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { ACCOUNT_STAYS, GUEST_STAYS, LEAVE, LEFT, SETTINGS, fillEmail, later, renewing, reopenLater, savedCopy, savedUser, submit, text, withApp } from '../check-helpers.mjs'

export const name = '"Use another account" from the cellar: about a minute on the phone\'s own clock, steady through slow checks, one more try first, and this phone only (#452, after part A)'

export const check = async () => {
  const leave = (page) => page.getByRole('button', { name: LEAVE })
  await Promise.all(['guest', 'free'].flatMap((account) => ['works', 'fails', 'slow'].map(async (once) => {
    let refuse = false
    let slow = false
    const scopes = []
    const routes = {
      ...renewing(() => (refuse ? { status: 503, body: {} } : undefined)),
      [SETTINGS]: () => (slow ? later(5000).then(() => ({ status: 200, body: {} })) : undefined),
      'POST /auth/v1/logout': ({ url }) => { scopes.push(url.searchParams.get('scope')) },
    }
    await withApp({ account, emailAccount: 'signed-out', routes }, async (page) => {
      const name = `${account}, ${once}`
      const copy = await savedCopy(page)
      await reopenLater(page, () => { refuse = true })
      const start = Date.now()
      assert.equal(await leave(page).count(), 0, name)
      await leave(page).waitFor({ timeout: 90_000 })
      assert.ok(Date.now() - start >= 55_000, `${name}: after ${Date.now() - start}ms`)
      if (once === 'slow') {
        slow = true
        const until = Date.now() + 25_000
        while (Date.now() < until) {
          assert.ok(await leave(page).isVisible(), `${name}: blinked`)
          await later(100)
        }
        return
      }
      await leave(page).click()
      const dialog = page.getByRole('alertdialog')
      assert.match(await dialog.innerText(), account === 'guest' ? /won't be able to get back to it/ : /signed out on this phone\. You can sign in to this account again later/)
      // It would work now.
      if (once === 'works') refuse = false
      await dialog.getByRole('button', { name: account === 'guest' ? 'Leave guest account' : 'Sign out' }).click()
      if (once === 'works') {
        await page.locator('.toast').filter({ hasText: account === 'guest' ? GUEST_STAYS : ACCOUNT_STAYS }).waitFor({ timeout: 15_000 })
        await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 15_000 })
        assert.equal(await savedUser(page), USER_ID, `${name}: kept`)
        return
      }
      await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor({ timeout: 15_000 })
      assert.deepEqual([await savedUser(page), await savedCopy(page)], [null, copy])
      await later(2000)
      assert.ok(scopes.every((scope) => scope === 'local'), `${name}: ${scopes}`)
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      await later(2000)
      assert.doesNotMatch(await text(page), /Barolo|Bring your wines/, name)
    })
  })))
}
