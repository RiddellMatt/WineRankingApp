import assert from 'node:assert/strict'
import { OFFLINE, SAVING, SETTINGS, WAYS_IN, expectNotice, later, notice, tap, withApp } from '../check-helpers.mjs'

export const name = 'the ways in stay where they are when the message clears, until the next tap or mode change (#428)'

export const check = async () => {
  const places = (page) => page.evaluate(() => [...document.querySelectorAll('.auth-commit button')].map((button) => button.getBoundingClientRect().top))
  const cases = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].flatMap((textScale) => ['offline', 'dead', 'email', 'sheet'].map((kind) => ({ size, theme, textScale, kind })))))
  const check = async ({ kind, ...look }) => {
    let up = true
    await withApp({ account: kind === 'sheet' ? 'guest' : 'signed-out', ...look, routes: { [SETTINGS]: () => ({ status: up ? 200 : 503, body: {} }) } }, async (page) => {
      const name = `${kind} ${Object.values(look).join(' ')}`
      if (kind === 'sheet') await tap(page, 'Save account')
      if (kind === 'email') await tap(page, 'Continue with email')
      // Where the buttons are in the page, however far it is scrolled.
      const layout = async () => (await places(page)).map((top, i, all) => Math.round(top - all[0]))
      const untouched = await layout()
      if (kind === 'dead') up = false
      else await page.context().setOffline(true)
      await expectNotice(page, WAYS_IN[0], kind === 'sheet' ? SAVING : OFFLINE)
      await later(300)
      const before = await places(page)
      up = true
      await page.context().setOffline(false)
      await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
      await later(300)
      assert.deepEqual(await places(page), before, `${name}: nothing moved`)
      assert.equal(await notice(page), '', `${name}: nothing left to read out`)
      if (kind === 'sheet') return
      // A mode change lets the room go.
      await tap(page, kind === 'email' ? 'Back' : 'Continue with email')
      await tap(page, kind === 'email' ? 'Continue with email' : 'Back')
      assert.deepEqual(await layout(), untouched, `${name}: back to normal`)
    })
  }
  for (let i = 0; i < cases.length; i += 8) await Promise.all(cases.slice(i, i + 8).map(check))
}
