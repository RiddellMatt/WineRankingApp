import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { ACCOUNT_RECONNECTING, LEAVE, LEFT, PASSWORD_SIGN_IN, RECONNECTING, assertOfferedInTime, countEmail, fillEmail, later, notice, renewing, savedCopy, savedRefreshToken, savedUser, submit, text, typed, waitToLeave, waitToLeaveUnanswered, watchRenewals, welcomeWithSaved, withApp } from '../check-helpers.mjs'

export const name = 'a server that answers but not about the session: kept, the form comes back, and "Use another account" asks before it ends it (#452)'

export const check = async () => {
  const answers = { 503: () => ({ status: 503, body: {} }), 'a code nobody knows': () => ({ status: 400, body: { code: 'something_new', message: 'No' } }), 'a proxy page': () => ({ status: 403, body: '<html>Sign in to the Wi-Fi</html>' }), 'no answer': () => new Promise(() => {}) }
  await Promise.all(Object.entries(answers).flatMap(([name, answer]) => ['guest', 'free'].map(async (account) => {
    let refuse = false
    await withApp({ account, emailAccount: 'pro', routes: renewing(() => (refuse ? answer() : undefined)) }, async (page) => {
      const sent = countEmail(page)
      await watchRenewals(page)
      await welcomeWithSaved(page)
      const saved = await savedRefreshToken(page)
      const copy = await savedCopy(page, USER_ID)
      await fillEmail(page)
      const fields = await typed(page)
      refuse = true
      await page.context().setOffline(false)
      await submit(page)
      await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
      const words = account === 'guest' ? RECONNECTING : ACCOUNT_RECONNECTING
      assert.equal(await notice(page), words)
      assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, `${name}: not after the first try`)
      const silent = name === 'no answer'
      const leave = await (silent ? waitToLeaveUnanswered : waitToLeave)(page)
      await assertOfferedInTime(page, `${name}, ${account}`)
      assert.equal(await notice(page), words)
      assert.equal(await page.locator('.auth-commit button:disabled').count(), 0, `${name}: the form can be used again`)
      // Gone while there is no connection, with its room kept.
      if (!silent) {
        const tops = () => page.evaluate(() => [...document.querySelectorAll('.auth-commit .btn')].map((button, i, all) => button.getBoundingClientRect().top - all[0].getBoundingClientRect().top))
        const before = await tops()
        await page.context().setOffline(true)
        await leave.waitFor({ state: 'hidden', timeout: 2000 })
        assert.deepEqual(await tops(), before)
        // Back, the minute starts again.
        await page.context().setOffline(false)
        await later(6000)
        assert.equal(await leave.isVisible(), false, `${name}: not straight after the connection returns`)
        await waitToLeave(page)
        await assertOfferedInTime(page, `${name}, ${account}, back online`)
        assert.deepEqual(await tops(), before)
      }

      const dialog = page.getByRole('alertdialog')
      await leave.click()
      assert.match(await dialog.innerText(), account === 'guest' ? /won't be able to get back to it, or to anything saved only in it/ : /signed out on this phone\. You can sign in to this account again later/)
      assert.equal(await page.evaluate(() => document.activeElement.innerText), 'Cancel')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await dialog.waitFor({ state: 'detached' })
      assert.deepEqual([sent, await savedRefreshToken(page), await typed(page), await notice(page)], [[], saved, fields, words])
      await leave.click()
      await dialog.getByRole('button', { name: account === 'guest' ? 'Leave guest account' : 'Sign out' }).click()
      await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
      assert.equal(await leave.count(), 0)
      await later(500)
      assert.deepEqual([sent, await savedRefreshToken(page), await typed(page)], [[], null, fields], 'ended, and nothing sent by itself')
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      await later(1500)
      assert.deepEqual([sent, await savedUser(page)], [[PASSWORD_SIGN_IN], SECOND_USER_ID], name)
      assert.match(await text(page), /Tried \(24\)/)
      assert.equal(await savedCopy(page, USER_ID), copy, "the first account's copy is left alone")
    })
  })))
}
