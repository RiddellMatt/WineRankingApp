import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { expireSession } from '../index.mjs'
import { APP_ONLY, TOKEN, WAYS_IN, countSignIns, later, savedRefreshToken, signOut, skipAhead, tap, withApp } from '../check-helpers.mjs'

export const name = 'signing out sticks offline, on a 429 and on a proxy page; a way in then starts afresh (#428)'

export const check = async () => {
  const failures = [null, { status: 429, body: { message: 'Too many requests' } }, { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }]
  await Promise.all(failures.flatMap((failure) => [false, true].map(async (tapAfter) => {
    let refuse = false
    const { session } = createBackend({ account: 'free' })
    await withApp({ account: 'free', routes: { [TOKEN]: () => (refuse ? failure : { status: 200, body: session() }) } }, async (page) => {
      const sent = countSignIns(page)
      await expireSession(page)
      const old = await savedRefreshToken(page)
      assert.ok(old)
      refuse = true
      if (!failure) await page.context().setOffline(true)
      await signOut(page)
      await page.locator('.auth-choices').waitFor({ timeout: 2000 })
      assert.equal(await savedRefreshToken(page), null, 'off the phone at once')
      refuse = false
      await page.context().setOffline(false)
      if (tapAfter) {
        await tap(page, WAYS_IN[0])
        await page.locator('.form-error').filter({ hasText: APP_ONLY }).waitFor()
        await tap(page, WAYS_IN[2])
        await page.locator('.tabs-dock').waitFor()
        await later(1500)
        assert.deepEqual(sent, ['/auth/v1/signup'])
        assert.notEqual(await savedRefreshToken(page), old, 'a new account')
      } else {
        await skipAhead(page, 90_000)
        await later(35_000)
        assert.ok(await page.locator('.auth-choices').isVisible(), 'the account does not open by itself')
        assert.equal(await savedRefreshToken(page), null)
      }
    })
  })))
}
