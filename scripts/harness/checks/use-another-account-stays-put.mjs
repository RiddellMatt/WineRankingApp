import assert from 'node:assert/strict'
import { DEAD, EMAIL_FORMS, LEFT, WAYS_IN, fillEmail, later, renewing, skipAhead, spots, strangersAt, waitToLeave, withApp } from '../check-helpers.mjs'
import { welcomeWithSaved } from '../settled.mjs'

export const name = 'the message, "Use another account" and the line after leaving never move the button that was tapped, or put another in its place (#452)'

export const check = async () => {
  const cases = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].flatMap((textScale) => ['choices', ...EMAIL_FORMS].map((kind) => ({ size, theme, textScale, kind })))))
  const check = async ({ kind, ...look }) => {
    const name = `${kind} ${Object.values(look).join(' ')}`
    let answer
    await withApp({ account: 'guest', ...look, routes: renewing(() => answer) }, async (page) => {
      await welcomeWithSaved(page)
      if (kind !== 'choices') await fillEmail(page, kind)
      answer = { status: 503, body: {} }
      const tapped = kind === 'choices' ? page.getByRole('button', { name: WAYS_IN[2] }) : page.locator('.auth-submit')
      await tapped.scrollIntoViewIfNeeded()
      await later(300)
      const ways = kind === 'choices' ? '.auth-commit .btn, .auth-guest' : '.auth-submit'
      const untouched = await spots(page, ways)
      const still = async (when) => {
        const now = await spots(page, ways)
        now.forEach(({ label, y }, i) => assert.ok(Math.abs(y - untouched[i].y) < 1.5, `${name}: ${label} moved ${y - untouched[i].y}px ${when}`))
        assert.deepEqual(await strangersAt(page, untouched), [], `${name}: ${when}`)
      }
      // First without a connection, with the banner up.
      await tapped.click()
      await page.locator('.auth-notice p').waitFor({ timeout: 12_000 })
      await later(300)
      await still('with the message')
      await page.context().setOffline(false)
      const leave = await waitToLeave(page)
      await later(300)
      await still('with "Use another account"')
      // All of the message and the button are on screen without scrolling by hand.
      for (const part of [page.locator('.auth-notice p'), leave]) {
        const box = await part.boundingBox()
        assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height, `${name}: on screen`)
      }
      const box = await leave.boundingBox()
      assert.ok(box.height >= 44, `${name}: 44px`)
      // A second, impatient tap: nothing moves while it runs, or after.
      await page.touchscreen.tap(untouched.at(-1).x + untouched.at(-1).width / 2, untouched.at(-1).y + untouched.at(-1).height / 2)
      await later(100)
      assert.equal(await page.getByRole('alertdialog').count(), 0, name)
      await still('during another try')
      await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
      const places = () => page.evaluate(() => [...document.querySelectorAll('.auth-commit .btn, .auth-guest')].map((button) => button.getBoundingClientRect().top))
      const before = await places()
      await later(6000)
      assert.deepEqual(await places(), before, `${name}: nothing moved while it showed`)
      await still('after another try')
      if (look.theme === 'white') {
        await waitToLeave(page)
        await leave.click()
        await page.getByRole('alertdialog').getByRole('button', { name: 'Leave guest account' }).click()
        await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
        await later(300)
        await still('after leaving')
        return
      }
      // Dead now: the message goes, and its room and the button's stay.
      answer = DEAD
      await skipAhead(page, 90_000)
      await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 20_000 })
      await later(300)
      assert.deepEqual(await places(), before, `${name}: nothing moved when it cleared`)
      assert.equal(await leave.count(), 0, `${name}: the button went too`)
    })
  }
  for (let i = 0; i < cases.length; i += 8) await Promise.all(cases.slice(i, i + 8).map(check))
}
