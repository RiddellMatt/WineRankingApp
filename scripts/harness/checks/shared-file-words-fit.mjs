import assert from 'node:assert/strict'
import { shareFile } from '../index.mjs'
import { importFile, importSheet, importTitle, later, tap, WAYS_IN, withApp } from '../check-helpers.mjs'

export const name = 'what the app says about a shared file fits at every size, and never covers the button it is about (#940)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))
/** On screen whole, and what a finger near each end and in the middle would hit. */
const reachable = (locator) => locator.evaluate((element) => {
  const { left, right, top, bottom, width, height } = element.getBoundingClientRect()
  return top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth && [0.1, 0.5, 0.9].every((x) => [0.15, 0.5, 0.85].every((y) => element.contains(document.elementFromPoint(left + width * x, top + height * y))))
})

export const check = async () => {
  const results = await Promise.allSettled(LOOKS.map(async (look) => {
    const at = Object.values(look).join(' ')
    const shot = (page, what) => process.env.HARNESS_SHOTS && page.screenshot({ path: `${process.env.HARNESS_SHOTS}/shared-${what}-${at.replaceAll(' ', '-')}.png` })
    const toast = (page) => page.locator('.toast')

    await withApp({ account: 'signed-out', phone: 'ios', ...look }, async (page) => {
      const line = page.locator('.auth-shared-file p')
      const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
      const legal = ['Privacy policy', 'Terms of use'].map((name) => page.getByRole('link', { name }))
      /** At large text the form is longer than a small phone: each is reached by scrolling to it. */
      const inReach = async (what, ...controls) => {
        for (const control of controls) {
          await control.evaluate((element) => element.scrollIntoView({ block: 'center' }))
          assert.ok(await reachable(control), `${at}: ${what}, ${control} is covered`)
        }
      }
      for (const offline of [false, true]) {
        const where = offline ? 'offline' : 'online'
        await page.context().setOffline(offline)
        if (offline) await page.locator('.offline-banner').waitFor()
        await shareFile(page, importFile(3))
        await line.getByText("Your file is ready. Sign in or tap Try it first, and we'll open it.", { exact: true }).waitFor()
        await later(400)
        await shot(page, `welcome-${where}`)
        // In the layout, so it covers nothing and stays: no toast to wait out.
        assert.equal(await page.locator('.toast').count(), 0, `${at}: a message over the welcome screen, ${where}`)
        assert.ok(await reachable(line), `${at}: the message isn't on screen whole, ${where}`)
        for (const name of [...WAYS_IN, 'Continue with email']) assert.ok(await reachable(page.getByRole('button', { name })), `${at}: "${name}" is covered, ${where}`)
        await inReach(`the welcome screen ${where}`, ...legal)

        await button('Continue with email').click()
        await page.locator('.auth-email-step').waitFor()
        await page.locator('.auth-screen').evaluate((screen) => (screen.scrollTop = 0))
        await later(400)
        await shot(page, `email-${where}`)
        assert.equal(await page.locator('.toast').count(), 0, `${at}: a message over the form, ${where}`)
        assert.ok(await reachable(line), `${at}: the message isn't on screen whole on the email step, ${where}`)
        const form = [button('Back'), ...WAYS_IN.slice(0, 2).map((name) => button(name)), page.locator('[name="email"]'), page.locator('[name="password"]'), page.locator('.auth-submit'), button(WAYS_IN[2]), ...legal]
        await inReach(`signing in ${where}`, ...form, button('Forgot password?'))
        await button('Need an account? Sign up').click()
        await line.waitFor()
        await inReach(`signing up ${where}`, ...form, page.locator('[name="displayName"]'), button('Already have an account? Sign in'))
        await shot(page, `signup-end-${where}`)
        await button('Back').click()
        await page.locator('.auth-choices').waitFor()
      }
    })

    await withApp({ account: 'pro', phone: 'ios', tabBar: 'ios', ...look }, async (page) => {
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
      await tap(page, 'Type it in')
      await page.locator('.wine-form-body').waitFor()
      await shareFile(page, importFile(3))
      await toast(page).getByText('Your file will open when you finish here.').waitFor()
      await later(400)
      await shot(page, 'form')
      assert.ok(await reachable(toast(page)), `${at}: the message over the form`)
      await page.locator('.wine-form-backdrop').getByRole('button', { name: /^(Close|Cancel)$/ }).first().click()
      await importTitle(page, '3 wines from your spreadsheet')
      // What it said isn't true any more.
      assert.equal(await toast(page).count(), 0, at)

      await shareFile(page, importFile(4))
      const question = page.getByRole('alertdialog', { name: 'Use the new file?' })
      await question.waitFor()
      await later(300)
      await shot(page, 'question')
      for (const button of await question.getByRole('button').all()) assert.ok(await reachable(button), `${at}: the question`)
      await question.getByRole('button', { name: 'Keep this one' }).click()
      await tap(page, 'Choose a different file')
      await shareFile(page, { name: 'gone.csv' }, { gone: true })
      const error = importSheet(page).getByRole('alert')
      await error.filter({ hasText: "We couldn't open that file." }).waitFor()
      await shot(page, 'error')
      assert.ok(await reachable(error), `${at}: the error`)
      assert.ok(await reachable(importSheet(page).getByRole('button', { name: 'Choose file' })), `${at}: Choose file`)

      await importSheet(page).locator('summary').click()
      const lines = importSheet(page).locator('.import-help li')
      assert.deepEqual((await lines.allInnerTexts()).slice(-2), [
        'From Mail, Gmail or a drive app, you can also share the file and choose Decanti.',
        'To pick from Google Drive or OneDrive: tap Choose file, then Browse, the ⋯ button, then Edit, and switch them on.',
      ])
      await lines.last().evaluate((line) => line.scrollIntoView({ block: 'end' }))
      await later(200)
      await shot(page, 'help')
      assert.ok(await reachable(importSheet(page).getByRole('button', { name: 'Choose file' })), `${at}: Choose file with the help open`)
    })
  }))
  const failed = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message)
  assert.equal(failed.length, 0, `${failed.length} of ${LOOKS.length} looks failed:\n${failed.join('\n')}`)
}
