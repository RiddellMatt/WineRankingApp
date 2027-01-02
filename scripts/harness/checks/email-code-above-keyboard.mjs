import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { fillEmail, later, pretendKeyboard, tap, withApp } from '../check-helpers.mjs'

export const name = 'the code screen with the keyboard up: where the code went, the note and what went wrong can be read, at every text size (#931)'

/** A stand-in for the ad above the iOS tab bar. */
const TAB_BAR_AND_AD_PX = 83 + 60
const ADDRESS = 'christopher.vandenberg@example-company.com'
const NOTE = '.auth-reset-intro p:nth-of-type(2)'

/**
 * Taps the form's button once the keyboard is up and the form has made room for it: a tap while the button moves
 * lands beside it. With a finger, because a slow mouse click lets the stand-in keyboard go before the button is up.
 */
async function press(page) {
  await page.waitForFunction(() => {
    const { top } = document.querySelector('.auth-submit').getBoundingClientRect()
    if (visualViewport.height === innerHeight || window.buttonAt?.top !== top) window.buttonAt = { top, since: performance.now() }
    return performance.now() - window.buttonAt.since > 500
  })
  await page.locator('.auth-submit').tap()
}

export const check = async () => {
  const failed = []
  for (const size of ['375x667', '430x932']) for (const textScale of [100, 112.5, 125, 150]) {
    const what = `${size} at ${textScale}%`
    /** Throws nothing: collects what isn't wholly between the pinned title and the keyboard. */
    const seen = async (page, screen, ...selectors) => {
      await later(900)
      for (const selector of selectors) {
        const { top, bottom, from, to } = await page.locator(selector).evaluate((el) => {
          const box = el.getBoundingClientRect()
          const pinned = document.querySelector('.auth-save-pinned')
          return { top: box.top, bottom: box.bottom, from: pinned && !pinned.contains(el) ? pinned.getBoundingClientRect().bottom : 0, to: visualViewport.height }
        })
        if (top < from - 0.5 || bottom > to + 0.5) failed.push(`${what}, ${screen}: ${selector} at ${top.toFixed(0)} to ${bottom.toFixed(0)}, seen from ${from.toFixed(0)} to ${to}`)
      }
      assert.ok(await page.evaluate(() => visualViewport.height < innerHeight), `${what}, ${screen}: the keyboard is up`)
    }
    const wrongAndOffline = async (page, mail, screen) => {
      await page.locator('.reset-code-input').fill('000000')
      await page.getByText("That code didn't work.").waitFor()
      await seen(page, `${screen}, wrong code`, '#auth-code-error', '.reset-code')
      // A guest's code is checked before it is sent (#1136).
      mail.next[screen === 'guest' ? 'POST rpc/is_my_email_code' : 'POST verify'] = null
      await page.locator('.reset-code-input').fill('111111')
      await page.getByText("Couldn't reach Decanti.").waitFor()
      await seen(page, `${screen}, no answer`, '#auth-code-error', '.auth-code-said .auth-submit')
    }

    const mail = confirmEmail()
    await withApp({ account: 'signed-out', size, textScale, routes: mail.routes }, async (page) => {
      await pretendKeyboard(page)
      await fillEmail(page, 'Create account')
      await press(page)
      await page.locator('.reset-code-input').waitFor()
      await seen(page, 'sign-up', '.auth-reset-email', NOTE, '.reset-code')
      // The keyboard goes and comes back, with the page scrolled meanwhile: the address shows again.
      await page.evaluate(() => {
        document.documentElement.classList.remove('keyboard-open')
        document.querySelector('.auth-screen').scrollTop = 9999
      })
      await later(400)
      await page.evaluate(() => document.documentElement.classList.add('keyboard-open'))
      await seen(page, 'sign-up, the keyboard back', '.auth-reset-email', NOTE, '.reset-code')
      await wrongAndOffline(page, mail, 'sign-up')
    })

    const saving = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
    await withApp({ account: 'guest', size, textScale, routes: saving.routes }, async (page) => {
      await pretendKeyboard(page)
      await tap(page, 'Save account')
      await tap(page, 'Continue with email')
      await page.locator('[name="displayName"]').fill('Gus')
      await page.locator('[name="email"]').fill(ADDRESS)
      await page.locator('[name="password"]').fill('grapes78')
      await seen(page, 'the save form', '#auth-save-title', '.auth-save-header button', '[name="password"]')
      await press(page)
      await page.locator('.reset-code-input').waitFor()
      await seen(page, 'guest', '#auth-save-title', '.auth-save-header button', '.auth-reset-email', '.reset-code')
      await wrongAndOffline(page, saving, 'guest')
      await seen(page, 'guest', '#auth-save-title', '.auth-save-header button')
      await tap(page, 'Not now')
      const enter = page.locator('.guest-save-code').getByRole('button', { name: 'Enter code' })
      await enter.waitFor()
      const { y, height } = await enter.boundingBox()
      const room = Number(size.split('x')[1]) - TAB_BAR_AND_AD_PX
      if (y + height > room || height < 44) failed.push(`${what}, the card: "Enter code" ends at ${(y + height).toFixed(0)}, with room to ${room}`)
    })
  }
  assert.deepEqual(failed, [])
}
