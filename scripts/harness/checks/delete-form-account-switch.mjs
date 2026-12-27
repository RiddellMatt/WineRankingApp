import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID, createBackend } from '../backend.mjs'
import { closeBrowser, finishSignIn } from '../index.mjs'
import { DOWN, GOOGLE, PROFILES, TOKEN, fillEmail, later, openEditProfile, openSaveSheet, refuseLogin, savedUser, signOut, startSignIn, submit, tap, withApp } from '../check-helpers.mjs'

export const name = 'an account deletion that was typed or started for one account never carries over to the next (#589)'

const DELETE = 'POST /functions/v1/delete-account'
const UNCONFIRMED = /Not confirmed with Apple/

const section = (page) => page.locator('#delete-account')
const form = (page) => page.locator('.account-delete-form')
const field = (page) => page.getByLabel('Type DELETE to confirm')
const submitDelete = (page) => form(page).locator('button[type=submit]')
const sheetUp = (page, n) => page.waitForFunction((count) => window.harnessPhone.appleSheets.length === count, n)
const endSheet = (page, answer) => page.evaluate((given) => window.harnessPhone.endAppleSheet(given), answer)

/** A guest on an iPhone, with an Apple login so that Apple's part can be left over too. `who`: whose token each deletion carried. */
const asGuest = async (options, check) => {
  const who = []
  const { answer = () => ({ status: 200, body: { ok: true, appleAccess: 'removed' } }), routes, ...rest } = options
  const other = createBackend({ account: 'pro', userId: SECOND_USER_ID, appleLogin: true })
  await withApp({
    account: 'guest', emailAccount: 'pro', phone: 'ios', appleLogin: true, appleSheet: true, ...rest,
    routes: {
      // The account signed in to has an Apple login as well.
      [TOKEN]: ({ body }) => (String(body?.auth_code).startsWith('signin-') ? { status: 200, headers: {}, body: other.session() } : undefined),
      [DELETE]: ({ headers }) => {
        who.push(JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).sub)
        return answer(who.length)
      },
      ...routes,
    },
  }, (page) => check(page, who))
}

const arm = async (page) => {
  await openEditProfile(page)
  await section(page).getByRole('button', { name: 'Delete account' }).click()
  await field(page).fill('DELETE')
}
const back = async (page) => {
  await page.locator('.nav-back').click()
  await form(page).waitFor({ state: 'detached' })
}
/** Google says that login has an account, so the guest signs in to it instead. */
const startOtherSignIn = async (page) => {
  await openSaveSheet(page)
  await startSignIn(page, GOOGLE)
  await startSignIn(page, await refuseLogin(page, GOOGLE))
}
/** The other account is open, and the offer to bring the guest's wines has been put away. */
const otherIsOpen = async (page, profileRead = true) => {
  for (let i = 0; i < 80 && (await savedUser(page)) !== SECOND_USER_ID; i++) await later(100)
  assert.equal(await savedUser(page), SECOND_USER_ID)
  // Without a profile the wines aren't offered yet.
  if (!profileRead) return void (await page.locator('.auth-save').waitFor({ state: 'detached' }))
  await page.getByText('Bring your wines with you?').waitFor({ timeout: 8000 })
  await page.locator('[aria-labelledby="upload-local-title"] button').last().click()
  await page.locator('[aria-labelledby="upload-local-title"]').waitFor({ state: 'detached' })
}
/** The sign-in that was left in the browser, for its redirect to arrive while the delete form is open. */
const leaveSignInOpen = async (page) => {
  await startOtherSignIn(page)
  await closeBrowser(page)
  await page.locator('.auth-screen .oauth.google:enabled').waitFor()
  await tap(page, 'Not now')
}

/** Only the button that starts a deletion: nothing typed, said or offered. */
const assertClean = async (page, where) => {
  await section(page).waitFor()
  assert.equal(await form(page).count(), 0, `${where}: no confirm form`)
  assert.deepEqual(await section(page).locator('.btn.danger').allInnerTexts(), ['Delete account'], where)
  assert.equal(await section(page).locator('.form-error, .account-delete-status').count(), 0, `${where}: no message`)
}
/** And starting one asks for the word again. */
const assertAsksAgain = async (page, where) => {
  await section(page).getByRole('button', { name: 'Delete account' }).click()
  assert.equal(await field(page).inputValue(), '', where)
  assert.equal(await submitDelete(page).isDisabled(), true, where)
  assert.equal(await submitDelete(page).innerText(), 'Delete account', where)
  assert.equal(await form(page).locator('.account-delete-status').innerText(), '', where)
  assert.equal(await section(page).getByRole('button', { name: 'Delete without it' }).count(), 0, where)
}

/** The other account's profile, while the guest's is answered as usual. */
const otherProfile = (answer) => ({ [PROFILES]: ({ url }) => (String(url).includes(SECOND_USER_ID) ? answer() : undefined) })

export const check = async () => {
  const cases = [
    // The report: DELETE typed, Back, signed in to an existing account. Then with its profile not there yet, or not at all.
    ...[
      ['profile read'],
      ['offline', undefined, true],
      ['profile still loading', otherProfile(() => new Promise(() => {}))],
      ['profile failed', otherProfile(() => DOWN)],
    ].map(([where, routes, offline]) => [where, () => asGuest({ routes }, async (page, who) => {
      await arm(page)
      await back(page)
      await startOtherSignIn(page)
      await finishSignIn(page)
      await otherIsOpen(page, !routes)
      if (offline) await page.context().setOffline(true)
      await openEditProfile(page)
      await assertClean(page, where)
      if (offline) await page.context().setOffline(false)
      await later(500)
      await assertAsksAgain(page, where)
      assert.deepEqual(who, [], where)
    })]),
    // Everything an attempt can leave: Apple's "not confirmed", then "Delete without it" and a server error.
    ...['after "Delete without it" failed', "after Apple didn't confirm"].map((where, n) => [where, () => asGuest({ answer: () => ({ status: 500, body: { error: 'Could not delete the account.' } }) }, async (page, who) => {
      const without = n === 0
      await arm(page)
      await submitDelete(page).click()
      await sheetUp(page, 1)
      await endSheet(page)
      await form(page).getByText(UNCONFIRMED).waitFor()
      if (without) {
        await form(page).getByRole('button', { name: 'Delete without it' }).click()
        await page.getByText('Could not delete the account.').waitFor()
      }
      await back(page)
      await startOtherSignIn(page)
      await finishSignIn(page)
      await otherIsOpen(page)
      await openEditProfile(page)
      await assertClean(page, where)
      await assertAsksAgain(page, where)
      // Their own deletion goes to Apple first.
      await field(page).fill('DELETE')
      await submitDelete(page).click()
      await sheetUp(page, 2)
      assert.deepEqual(who, without ? [USER_ID] : [], where)
    })]),
    // The sign-in lands while the form is open: before Apple's sheet, or under it. Its answer deletes nothing.
    ...['notice', 'sheet', 'same moment'].map((when) => [`sign-in lands: ${when}`, () => asGuest({}, async (page, who) => {
      await leaveSignInOpen(page)
      await arm(page)
      await submitDelete(page).click()
      if (when !== 'notice') await sheetUp(page, 1)
      if (when === 'same moment') {
        // Apple answers as soon as the new account is saved on the phone, before the screen knows.
        await page.evaluate((id) => {
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (key, value) {
            write.call(this, key, value)
            if (key.endsWith('-auth-token') && value.includes(id)) window.harnessPhone.endAppleSheet({ authorizationCode: 'the-code' })
          }
        }, SECOND_USER_ID)
      }
      await finishSignIn(page)
      await otherIsOpen(page)
      if (when === 'sheet') await endSheet(page, { authorizationCode: 'the-code' })
      await later(1500)
      assert.deepEqual(who, [], when)
      assert.equal(await page.evaluate(() => window.harnessPhone.appleSheets.length), when === 'notice' ? 0 : 1, when)
      await assertClean(page, when)
      await assertAsksAgain(page, when)
    })]),
    // The guest's deletion is already on its way: its answer, good or bad, is not the new account's.
    ...[{ status: 200, body: { ok: true, appleAccess: 'removed' } }, null].map((late) => {
      let land
      const where = late ? 'late success' : 'late lost answer'
      return [where, () => asGuest({ answer: () => new Promise((resolve) => { land = () => resolve(late) }) }, async (page, who) => {
        await leaveSignInOpen(page)
        await arm(page)
        await submitDelete(page).click()
        await sheetUp(page, 1)
        await endSheet(page, { authorizationCode: 'the-code' })
        for (let i = 0; i < 50 && !land; i++) await later(100)
        await finishSignIn(page)
        await otherIsOpen(page)
        await assertClean(page, where)
        land()
        await later(1500)
        assert.equal(await savedUser(page), SECOND_USER_ID, `${where}: still signed in`)
        await assertClean(page, where)
        await assertAsksAgain(page, where)
        assert.deepEqual(who, [USER_ID], where)
      })]
    }),
    // Signed out, then in as someone else.
    ['signed out and in', () => withApp({ account: 'free', emailAccount: 'pro' }, async (page) => {
      await arm(page)
      await back(page)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor()
      await openEditProfile(page)
      await assertClean(page, 'signed out and in')
      await assertAsksAgain(page, 'signed out and in')
    })],
    // A guest who saves their account is the same person: what they typed stays.
    ['the same account', () => asGuest({}, async (page) => {
      await arm(page)
      await back(page)
      await openSaveSheet(page)
      await startSignIn(page, GOOGLE)
      await finishSignIn(page)
      await page.getByText('Account saved. Your cellar is safe.').waitFor()
      assert.equal(await savedUser(page), USER_ID)
      await openEditProfile(page)
      assert.equal(await field(page).inputValue(), 'DELETE', 'the same account')
      assert.equal(await submitDelete(page).isDisabled(), false, 'the same account')
    })],
  ]
  // Each one that fails is named, not only the first.
  const failed = (await Promise.allSettled(cases.map(([, run]) => run()))).flatMap(({ reason }, n) => (reason ? [`${cases[n][0]}: ${reason.message}`] : []))
  assert.equal(failed.length, 0, failed.join('\n'))
}
