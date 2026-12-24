import assert from 'node:assert/strict'
import { LEAVE, SETTINGS, WAYS_IN, fillEmail, later, renewing, signOut, submit, tap, welcomeWithSaved, withApp } from '../check-helpers.mjs'

export const name = "giving an account up, on the phone's own clock: offered after a minute, gone with the server, and the next sign-in opens at once (#452)"

export const check = async () => {
  const visible = (page) => page.getByRole('button', { name: LEAVE }).isVisible()
  let refuse = false
  let quiet = false
  const offered = withApp({ account: 'guest', emailAccount: 'pro', routes: { ...renewing(() => (refuse ? { status: 503, body: {} } : undefined)), [SETTINGS]: () => (quiet ? later(60_000).then(() => null) : undefined) } }, async (page) => {
    await welcomeWithSaved(page)
    refuse = true
    await fillEmail(page)
    await page.context().setOffline(false)
    const start = Date.now()
    await submit(page)
    while (Date.now() - start < 58_000) {
      assert.equal(await visible(page), false, `offered after ${Date.now() - start}ms`)
      await later(500)
    }
    await page.getByRole('button', { name: LEAVE }).waitFor({ timeout: 60_000 })
    quiet = true
    const quietAt = Date.now()
    await page.getByRole('button', { name: LEAVE }).waitFor({ state: 'hidden', timeout: 20_000 })
    // The look on its way or the next one, 5 seconds later, gets no answer for 8 seconds.
    assert.ok(Date.now() - quietAt < 14_500, `gone ${Date.now() - quietAt}ms after the server stopped answering`)
  })
  // Signed out 14 seconds into a launch that is still trying: nothing waits for it.
  const early = ['email', 'guest'].map((how) => {
    let down = false
    return withApp({ account: 'free', emailAccount: 'pro', routes: renewing(() => (down ? { status: 503, body: {} } : undefined)) }, async (page) => {
      down = true
      await page.reload()
      await page.locator('.tabs-dock').waitFor()
      await later(14_000)
      await signOut(page)
      await page.locator('.auth-choices').waitFor({ timeout: 2000 })
      if (how === 'email') await fillEmail(page)
      const start = Date.now()
      await (how === 'email' ? submit(page) : tap(page, WAYS_IN[2]))
      await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
      assert.ok(Date.now() - start < 3000, `${how}: ${Date.now() - start}ms`)
    })
  })
  await Promise.all([offered, ...early])
}
