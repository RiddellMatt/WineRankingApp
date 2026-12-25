import assert from 'node:assert/strict'
import { NEEDS_CONNECTION, later, openEditProfile, withApp } from '../check-helpers.mjs'

export const name = "deleting an account with an Apple login asks Apple first, and never depends on it (#615)"

const ASKING = 'Apple will ask you to confirm.'
const UNCONFIRMED = /Not confirmed with Apple, so nothing was deleted\./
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
    // Under the iPhone's own tab bar the web dock is hidden, so it is pressed from the page.
    if (options.tabBar) {
      // The ad's place arrives a few seconds after launch.
      await page.waitForFunction(() => document.documentElement.classList.contains('show-banner-ad'))
      await page.locator('.tabs-dock button').last().evaluate((tab) => tab.click())
      await page.getByRole('button', { name: /Edit profile/ }).click()
    } else await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await check(page, sent)
  })
}
/**
 * Their words and the two ways to delete are on screen together: below the nav
 * bar, and above the dock, or above the ad's place over the iPhone's own tab bar.
 */
const inView = (page) => page.evaluate(() => {
  const box = (element) => element.getBoundingClientRect()
  const find = (selector) => box(document.querySelector(selector))
  const ad = getComputedStyle(document.documentElement, '::after')
  const floor = document.documentElement.classList.contains('native-ios-tab-bar')
    ? innerHeight - parseFloat(ad.bottom) - parseFloat(ad.height)
    : find('.tabs-dock').top
  const choices = [...document.querySelectorAll('.account-delete-actions button')].slice(0, 2)
  return find('.account-delete-status').top >= find('.content').top && choices.every((choice) => box(choice).bottom <= floor)
})
/** With motion on. Without View Transitions is the path iOS 15 to 17 takes. */
const withMotion = async (page, transitions) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  if (!transitions) await page.evaluate(() => { document.startViewTransition = undefined })
}
/** Taps and holds the page where its animation starts, so it is still leaving when the wait ends. */
const tapAndHoldPage = (tap) => tap.evaluate((element) => {
  element.click()
  const held = document.querySelector('.content').getAnimations()
  held.forEach((animation) => animation.pause())
  window.finishLeaving = () => held.forEach((animation) => animation.play())
  return held.length
})
/** One finger from the left edge, as BackButton hears it. */
const finger = (page, type, x) => page.evaluate(([event, clientX]) => {
  const touch = new Touch({ identifier: 1, target: document.body, clientX, clientY: 300 })
  window.dispatchEvent(new TouchEvent(event, { bubbles: true, cancelable: true, touches: event === 'touchend' ? [] : [touch], changedTouches: [touch] }))
}, [type, x])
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
    // The smallest phone at large text: "nothing was deleted" stays with the choices.
    // Both without and with the iPhone's own tab bar, where a free account also has the ad.
    ...[125, 150].flatMap((textScale) => [null, 'ios'].map((tabBar) => run({ textScale, tabBar }, { ok: true }, async (page) => {
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
      await endSheet(page)
      await button(page, 'Delete without it').waitFor()
      await later(300)
      assert.equal(await inView(page), true, `at ${textScale}% text, ${tabBar ?? 'web'} tab bar`)
    }))),
    // "Delete without it", then a server that fails: the retry doesn't ask Apple. Cancel forgets the choice.
    run({}, (n) => (n < 3 ? { status: 500, body: { error: 'Could not delete the account.' } } : { status: 200, body: { ok: true, appleAccess: 'not_removed' } }), async (page, sent) => {
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
      await endSheet(page)
      await button(page, 'Delete without it').click()
      await page.getByText('Could not delete the account.').waitFor()
      await button(page, 'Delete account').click()
      await page.getByText('Could not delete the account.').waitFor()
      await later(1200)
      assert.deepEqual([(await sheets(page)).length, sent], [1, [{ confirm: 'DELETE' }, { confirm: 'DELETE' }]])
      await button(page, 'Cancel').click()
      await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
      await page.getByLabel('Type DELETE to confirm').fill('DELETE')
      await button(page, 'Delete account').click()
      await sheetUp(page, 2)
    }),
    // Leaving while the line shows: no sheet, by Back, by another tab, or by going back and returning.
    ...['back', 'tab', 'return'].map((way) => run({}, { ok: true }, async (page, sent) => {
      await button(page, 'Delete account').click()
      await page.getByText(ASKING).waitFor()
      if (way === 'tab') await page.locator('.tabs-dock button').first().click()
      else await page.locator('.nav-back').click()
      if (way === 'return') await page.getByRole('button', { name: /Edit profile/ }).click()
      await later(1500)
      assert.deepEqual([await sheets(page), sent], [[], []], way)
      // And it can be started again.
      if (way === 'return') {
        await button(page, 'Delete account').click()
        await sheetUp(page, 1)
      }
    })),
    // With motion on, the page is still on its way out when the wait ends: no sheet.
    ...['back', 'tab'].map((way) => run({}, { ok: true }, async (page, sent) => {
      await withMotion(page, false)
      await button(page, 'Delete account').click()
      await page.getByText(ASKING).waitFor()
      const tap = way === 'back' ? page.locator('.nav-back') : page.locator('.tabs-dock button').last()
      assert.equal(await tapAndHoldPage(tap), 1, `${way}: the page is animating out`)
      await later(1500)
      assert.equal(await form(page).count(), 1, `${way}: still leaving`)
      assert.deepEqual([await sheets(page), sent], [[], []], way)
      await page.evaluate(() => window.finishLeaving())
      await form(page).waitFor({ state: 'detached' })
      assert.deepEqual([await sheets(page), sent], [[], []], way)
    })),
    // A swipe from the edge: held past the wait, then finished or let spring back.
    ...[true, false].flatMap((transitions) => [300, 20].map((end) => run({}, { ok: true }, async (page, sent) => {
      const way = `swipe to ${end}, ${transitions ? 'with' : 'without'} View Transitions`
      await withMotion(page, transitions)
      await button(page, 'Delete account').click()
      await page.getByText(ASKING).waitFor()
      await finger(page, 'touchstart', 10)
      await finger(page, 'touchmove', 80)
      await later(1500)
      assert.deepEqual([await sheets(page), sent], [[], []], way)
      // Slowly enough not to count as a flick.
      await finger(page, 'touchmove', end)
      await later(200)
      await finger(page, 'touchmove', end)
      await finger(page, 'touchend', end)
      if (end === 300) return form(page).waitFor({ state: 'detached' })
      // Stayed after all: it can be started again.
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
    }))),
    // Taken off the form while the sheet is up: its answer deletes nothing.
    run({}, { ok: true }, async (page, sent) => {
      await button(page, 'Delete account').click()
      await sheetUp(page, 1)
      await page.locator('.nav-back').evaluate((back) => back.click())
      await form(page).waitFor({ state: 'detached' })
      await endSheet(page, { authorizationCode: 'the-code' })
      await later(1000)
      assert.deepEqual(sent, [])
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
