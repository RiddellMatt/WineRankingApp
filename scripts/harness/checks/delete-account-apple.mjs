import assert from 'node:assert/strict'
import { NEEDS_CONNECTION, later, openEditProfile, withApp } from '../check-helpers.mjs'

export const name = "deleting an account with an Apple login asks Apple first, and never depends on it (#615)"

const ASKING = 'Apple will ask you to confirm.'
const UNCONFIRMED = /Apple couldn’t confirm, so nothing was deleted\./
const LEFT = /Your account was deleted\. Your Apple Account may still list Decanti\./
const DELETE = 'POST /functions/v1/delete-account'

const sheets = (page) => page.evaluate(() => window.harnessPhone.appleSheets)
const endSheet = (page, answer) => page.evaluate((given) => window.harnessPhone.endAppleSheet(given), answer)
const sheetUp = (page, n) => page.waitForFunction((count) => window.harnessPhone.appleSheets.length === count, n)
const form = (page) => page.locator('.account-delete-form')
const button = (page, label) => form(page).getByRole('button', { name: label })

/** Opens the app with a delete-account function that notes what it was sent. */
const run = (options, answer, check) => {
  const sent = []
  const routes = { [DELETE]: ({ body }) => (sent.push(body), typeof answer === 'function' ? answer(sent.length) : { status: 200, body: answer }) }
  return withApp({ account: 'free', phone: 'ios', appleLogin: true, appleSheet: true, routes, ...options }, async (page) => {
    await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await check(page, sent)
  })
}
const welcome = async (page) => {
  await page.locator('.auth-welcome').waitFor()
  await later(300)
  return page.locator('.auth-notice').innerText()
}

export const check = async () => {
  await Promise.all([
    run({}, { ok: true, appleAccess: 'removed' }, async (page, sent) => {
      await button(page, 'Delete account').click()
      await page.getByText(ASKING).waitFor()
      assert.deepEqual(await sheets(page), [], 'the line comes before the sheet')
      assert.equal(await form(page).locator('button[type=submit]').isDisabled(), true)
      // A second tap, and Return in the field, start nothing.
      await form(page).evaluate((element) => { element.querySelector('button').click(); element.requestSubmit() })
      await sheetUp(page, 1)
      await later(1200)
      assert.equal((await sheets(page)).length, 1)
      assert.equal((await sheets(page))[0].forDeletion, true)
      assert.deepEqual(sent, [])
      await endSheet(page, { authorizationCode: 'the-code' })
      assert.equal(await welcome(page), '', 'success says nothing about Apple')
      assert.deepEqual(sent, [{ confirm: 'DELETE', appleCode: 'the-code' }])
    }),
    run({}, { ok: true, appleAccess: 'not_removed' }, async (page, sent) => {
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
      await endSheet(page)
      await form(page).getByText(UNCONFIRMED).waitFor()
      assert.deepEqual(sent, [], 'a closed sheet deletes nothing')
      await button(page, 'Try again').click()
      await sheetUp(page, 2)
      await endSheet(page)
      await button(page, 'Delete without it').click()
      assert.match(await welcome(page), LEFT)
      assert.deepEqual(sent, [{ confirm: 'DELETE' }])
      // Once: not after coming back from somewhere, and not after a relaunch.
      await page.reload()
      assert.equal(await welcome(page), '')
    }),
    // A server that fails after Apple said yes: today's error, and another try.
    run({}, (n) => (n === 1 ? { status: 500, body: { error: 'Could not delete the account.' } } : { status: 200, body: { ok: true, appleAccess: 'removed' } }), async (page, sent) => {
      for (const n of [1, 2]) {
        await button(page, 'Delete account').click()
        await sheetUp(page, n)
        await endSheet(page, { authorizationCode: `code-${n}` })
        if (n === 1) await page.getByText('Could not delete the account.').waitFor()
      }
      assert.equal(await welcome(page), '')
      assert.equal(sent.length, 2)
    }),
    run({}, { ok: true }, async (page, sent) => {
      await page.context().setOffline(true)
      await button(page, 'Delete account').click()
      await page.getByText(NEEDS_CONNECTION).waitFor()
      await later(1200)
      assert.deepEqual([await sheets(page), sent], [[], []])
    }),
    // Without an Apple login: no line, no sheet, no note.
    run({ appleLogin: false }, { ok: true }, async (page, sent) => {
      const lines = []
      await page.exposeFunction('noteLine', (line) => lines.push(line))
      await form(page).locator('.account-delete-status').evaluate((status) => new MutationObserver(() => window.noteLine(status.textContent)).observe(status, { childList: true, subtree: true }))
      await button(page, 'Delete account').click()
      assert.equal(await welcome(page), '')
      assert.deepEqual([await sheets(page), sent, lines], [[], [{ confirm: 'DELETE' }], []])
    }),
    // Android, and the function from before #615: deletes at once, then the directions.
    ...[{ ok: true, appleAccess: 'not_removed' }, { ok: true }].map((answer) => run({ phone: 'android', appleSheet: false }, answer, async (page, sent) => {
      await button(page, 'Delete account').click()
      assert.match(await welcome(page), LEFT)
      assert.deepEqual(sent, [{ confirm: 'DELETE' }])
    })),
  ])
}
