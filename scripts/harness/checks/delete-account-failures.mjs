import assert from 'node:assert/strict'
import { DEAD, later, openEditProfile, renewing, withApp } from '../check-helpers.mjs'
import { expireSession } from '../index.mjs'

export const name = 'a slow account deletion says so after 10 s, and a failed one says why in plain words (#662) that this login can act on (#709, #718)'

const DELETE = 'POST /functions/v1/delete-account'
export const SLOW = 'Still deleting your account. Keep Decanti open.'
export const UNCONFIRMED = "We couldn't confirm your account was deleted. Check your connection and try again."
const MAY_BE_GONE = "We couldn't confirm your sign-in. Your account may already be deleted."
const SIGNED_OUT = {
  guest: `${MAY_BE_GONE} Connect to the internet, close Decanti completely and open it again. If your cellar opens, delete your account again. If it opens empty and you see this message again, your account is already gone.`,
  email: `${MAY_BE_GONE} Sign out, then sign in again. If you get in, delete your account again. If your email and password don't match, it's probably already gone.`,
  apple: `${MAY_BE_GONE} Sign out, then sign in with Apple. If you get in, delete your account again, even if your cellar is empty.`,
  google: `${MAY_BE_GONE} Sign out, then sign in with Google. If you get in, delete your account again, even if your cellar is empty.`,
}
const APPLE_UNSURE = 'Not confirmed with Apple, and your account may already be deleted. Try again, or delete without Apple’s confirmation and remove Decanti from your Apple Account yourself.'
const REFUSED = { status: 401, body: { error: 'Invalid session.' } }
/** An account of that kind, on an iPhone with Apple's sheet. */
const ACCOUNTS = {
  guest: { account: 'guest' }, email: {}, apple: { appleLogin: true, appleSheet: true },
  google: { googleLogin: true },
}

const form = (page) => page.locator('.account-delete-form')
const button = (page, label) => form(page).getByRole('button', { name: label })
const status = (page) => form(page).locator('.account-delete-status')
const error = (page) => page.locator('.account-delete > .form-error')
/** The 10 s waits running now. The page's timers of that length only run when `tenSeconds` says so. */
const waits = (page) => page.evaluate(() => window.harnessWaits.size)
const tenSeconds = (page) => page.evaluate(() => { for (const run of window.harnessWaits.values()) run(); window.harnessWaits.clear() })

/** Opens the delete form with DELETE typed. The function answers when `answer` is called. */
export const run = (options, check) => {
  let answer
  let asked = 0
  const routes = { ...options.routes, [DELETE]: () => (asked++, new Promise((resolve) => { answer = resolve })) }
  return withApp({ account: 'free', phone: 'ios', ...options, routes }, async (page) => {
    if (options.tabBar) {
      // The ad's place arrives a few seconds after launch.
      await page.waitForFunction(() => document.documentElement.classList.contains('show-banner-ad'))
      await page.locator('.tabs-dock button').last().evaluate((tab) => tab.click())
      await page.getByRole('button', { name: /Edit profile/ }).click()
    } else await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await page.evaluate(() => {
      const { setTimeout: set, clearTimeout: clear } = window
      window.harnessWaits = new Map()
      window.setTimeout = (run, ms, ...args) => {
        if (ms !== 10_000) return set(run, ms, ...args)
        const id = set(() => {}, 2 ** 31 - 1)
        window.harnessWaits.set(id, run)
        return id
      }
      window.clearTimeout = (id) => (window.harnessWaits.delete(id), clear(id))
    })
    const start = async (label = 'Delete account') => {
      const before = asked
      await button(page, label).click()
      while (asked === before) await later(20)
    }
    await check(page, { start, answer: (given) => answer(given), asked: () => asked })
  })
}

/** Every line of it is on screen with nothing over it: below the nav bar, above the tab bar, the ad's place and the offline pill. */
export async function assertReadable(locator, what) {
  const covered = await locator.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const ad = getComputedStyle(document.documentElement, '::after')
    const floor = document.documentElement.classList.contains('native-ios-tab-bar') ? innerHeight - parseFloat(ad.bottom) - parseFloat(ad.height) : innerHeight
    return [...range.getClientRects()].flatMap((line) => [line.top + 1, line.bottom - 1].flatMap((y) => [line.left + 1, line.right - 1].map((x) => {
      const top = document.elementFromPoint(x, y)
      return y <= floor && top && (element.contains(top) || top.contains(element)) ? null : `${Math.round(x)},${Math.round(y)} (${top?.className ?? 'off screen'}, floor ${Math.round(floor)})`
    }))).filter(Boolean)
  })
  assert.deepEqual(covered, [], what)
}

const sheetUp = (page, n) => page.waitForFunction((count) => window.harnessPhone.appleSheets.length === count, n)
const endSheet = (page, given) => page.evaluate((value) => window.harnessPhone.endAppleSheet(value), given)
/** Deletes, through Apple's first sheet with an Apple login, and gets `lost` as the answer. */
async function tryAndLose(page, { start, answer }, login, lost) {
  const started = start()
  if (login === 'apple') {
    await sheetUp(page, 1)
    await endSheet(page, { authorizationCode: 'c' })
  }
  await started
  answer(lost)
  await error(page).waitFor()
  await later(200)
}
/** Apple's sheet closed after such a try: one message, and all three buttons. */
async function assertAppleUnsure(page) {
  await button(page, 'Delete without it').waitFor()
  await later(200)
  assert.equal(await status(page).innerText(), APPLE_UNSURE)
  assert.equal(await error(page).count(), 0, 'no red error beside it')
  for (const label of ['Try again', 'Delete without it', 'Cancel']) assert.equal(await button(page, label).isEnabled(), true, label)
}

/** After a failure: DELETE is still typed, both buttons work, and they are still signed in with their wines. */
async function assertCanRetry(page) {
  assert.equal(await page.getByLabel('Type DELETE to confirm').inputValue(), 'DELETE')
  assert.equal(await button(page, 'Delete account').isEnabled(), true)
  assert.equal(await button(page, 'Cancel').isEnabled(), true)
  assert.equal(await status(page).innerText(), '')
  assert.equal(await waits(page), 0)
  assert.notEqual(await page.evaluate(() => Object.keys(localStorage).find((key) => key.startsWith('decanti.cellar-cache.v1.')) ?? null), null, 'the phone keeps its copy')
}

export const LAYOUTS = ['375x667', '430x932'].flatMap((size) => [100, 150].flatMap((textScale) => ['red', 'white'].flatMap((theme) => [null, 'ios'].map((tabBar) => ({ size, textScale, theme, tabBar })))))

export const check = async () => {
  // Both messages can be read at every size, text size and theme, with and without the iPhone's own tab bar and the ad.
  const readable = async (layout) => {
    const what = Object.values(layout).join(' ')
    await run(layout, async (page, { start, answer }) => {
      await start()
      await later(300)
      assert.equal(await status(page).innerText(), '', 'nothing before 10 s')
      // Scrolled away while waiting: each message brings itself into view.
      await page.locator('.content').evaluate((content) => content.scrollTo(0, 0))
      await tenSeconds(page)
      await status(page).getByText(SLOW).waitFor()
      await later(200)
      await assertReadable(status(page).locator('p'), `slow, ${what}`)
      // The connection goes for good: the offline pill arrives as well.
      await page.context().setOffline(true)
      await page.locator('.offline-banner').waitFor()
      answer(null)
      await error(page).waitFor()
      await later(400)
      assert.equal(await error(page).innerText(), UNCONFIRMED)
      await assertReadable(error(page), `offline error, ${what}`)
      await assertCanRetry(page)
      await page.context().setOffline(false)
      await page.locator('.offline-banner').waitFor({ state: 'detached' })
      // Again, this time answered by a server in front of the function.
      await page.locator('.content').evaluate((content) => content.scrollTo(0, 0))
      await start()
      assert.equal(await error(page).count(), 0)
      answer({ status: 504, body: '<html>' })
      await error(page).waitFor()
      await later(200)
      await assertReadable(error(page), `error, ${what}`)
      await assertCanRetry(page)
    })
  }
  for (let n = 0; n < LAYOUTS.length; n += 4) await Promise.all(LAYOUTS.slice(n, n + 4).map(readable))
  // Each login's own words after a 401 (#709), and Apple's sheet closed after one (#718).
  const refused = LAYOUTS.flatMap((layout) => Object.keys(ACCOUNTS).map((login) => ({ layout, login })))
  for (let n = 0; n < refused.length; n += 4) await Promise.all(refused.slice(n, n + 4).map(({ layout, login }) => {
    const what = `${login}, ${Object.values(layout).join(' ')}`
    return run({ ...ACCOUNTS[login], ...layout }, async (page, attempt) => {
      await tryAndLose(page, attempt, login, REFUSED)
      assert.equal(await error(page).innerText(), SIGNED_OUT[login])
      await assertReadable(error(page), what)
      await assertCanRetry(page)
      if (login !== 'apple') return
      await button(page, 'Delete account').click()
      await sheetUp(page, 2)
      await endSheet(page)
      await assertAppleUnsure(page)
      await assertReadable(status(page).locator('p'), `Apple's sheet closed, ${what}`)
      for (const label of ['Try again', 'Delete without it', 'Cancel']) {
        await button(page, label).evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await assertReadable(button(page, label), `${label}, ${what}`)
      }
    })
  }))
  await Promise.all([
    // A 401 in the error's colour, then a deletion that works.
    run({ textScale: 150, tabBar: 'ios' }, async (page, { start, answer }) => {
      await start()
      answer(REFUSED)
      await error(page).waitFor()
      // The error is in the error colour, not the explanation's grey.
      const colour = (locator) => locator.evaluate((element) => getComputedStyle(element).color)
      assert.notEqual(await colour(error(page)), await colour(page.locator('#delete-account-help')))
      // Confirmed gone, then the saved session won't come off the phone: the welcome screen, not a failure.
      await start()
      await page.evaluate(() => {
        const remove = Storage.prototype.removeItem
        Storage.prototype.removeItem = function (key) {
          if (key.endsWith('-auth-token')) throw new Error('storage failed')
          remove.call(this, key)
        }
      })
      answer({ status: 200, body: { ok: true } })
      await page.locator('.auth-welcome').waitFor()
    }),
    // A lost answer, then Apple's sheet closed on the retry: that try may have deleted the account.
    ...[null, REFUSED].map((lost) =>
      run(ACCOUNTS.apple, async (page, attempt) => {
        const { start, answer, asked } = attempt
        await tryAndLose(page, attempt, 'apple', lost)
        await button(page, 'Delete account').click()
        await sheetUp(page, 2)
        await endSheet(page)
        await assertAppleUnsure(page)
        assert.equal(asked(), 1)
        // Cancelling the form doesn't make the first try any more certain.
        await button(page, 'Cancel').click()
        await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
        await page.getByLabel('Type DELETE to confirm').fill('DELETE')
        await button(page, 'Delete account').click()
        await sheetUp(page, 3)
        await endSheet(page)
        await assertAppleUnsure(page)
        await start('Delete without it')
        answer({ status: 200, body: { ok: true } })
        await page.locator('.auth-welcome').waitFor()
      }),
    ),
    // What a guest is told to do works: gone, the welcome screen; still there, the cellar and Delete account.
    ...[true, false].map((gone) => {
      let refuse = false
      const routes = renewing(() => (refuse ? DEAD : undefined))
      return run({ account: 'guest', routes }, async (page, attempt) => {
        await tryAndLose(page, attempt, 'guest', REFUSED)
        assert.equal(await error(page).innerText(), SIGNED_OUT.guest)
        refuse = gone
        await expireSession(page)
        await page.reload()
        if (gone) return page.locator('.auth-welcome').waitFor()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await openEditProfile(page)
        await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
        await page.getByLabel('Type DELETE to confirm').waitFor()
      })
    }),
    // Gone, and reopened while the token is still good (#709): the refused renewal keeps the session,
    // so an empty cellar opens, and deleting again says what that means.
    (() => {
      let gone = false
      let refused = 0
      const routes = {
        ...renewing(() => (gone ? (refused++, DEAD) : undefined)),
        'GET /auth/v1/user': () => (gone ? { status: 403, body: { code: 'user_not_found', message: 'User from sub claim in JWT does not exist' } } : undefined),
        'GET /rest/v1/wines': () => (gone ? { status: 200, body: [] } : undefined),
        'GET /rest/v1/profiles': ({ headers }) => {
          if (!gone) return undefined
          return headers.accept?.includes('pgrst.object') ? { status: 406, body: { code: 'PGRST116', message: 'The result contains 0 rows' } } : { status: 200, body: [] }
        },
      }
      return run({ account: 'guest', routes }, async (page, attempt) => {
        await tryAndLose(page, attempt, 'guest', REFUSED)
        gone = true
        await page.reload()
        await page.waitForFunction(() => document.querySelector('.cellar-segment-btn')?.textContent.includes('(0)'))
        await later(1000)
        assert.ok(refused > 0, 'the renewal at launch was refused')
        assert.equal(await page.locator('.auth-welcome').count(), 0)
        assert.equal(await page.locator('.wine-list .wine-name').count(), 0)
        await openEditProfile(page)
        await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
        await page.getByLabel('Type DELETE to confirm').fill('DELETE')
        await attempt.start()
        attempt.answer(REFUSED)
        await error(page).waitFor()
        assert.equal(await error(page).innerText(), SIGNED_OUT.guest)
        assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /nothing was deleted/i)
      })
    })(),
    // The 10 s start once Apple's sheet has closed, also for "Delete without it".
    run(ACCOUNTS.apple, async (page, { start, answer, asked }) => {
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
      await later(500)
      assert.deepEqual([await waits(page), asked()], [0, 0], 'not while the sheet is up')
      await endSheet(page)
      await start('Delete without it')
      assert.equal(await waits(page), 1)
      await tenSeconds(page)
      await status(page).getByText(SLOW).waitFor()
      answer(null)
      await error(page).waitFor()
      await assertCanRetry(page)
    }),
  ])
}
