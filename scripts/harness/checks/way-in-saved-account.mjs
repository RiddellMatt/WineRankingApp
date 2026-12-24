import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { RECONNECTING, TOKEN, WAYS_IN, countSignIns, expectNotice, savedRefreshToken, skipAhead, tap, welcomeWithSaved, withApp } from '../check-helpers.mjs'

export const name = 'way in, a saved account: put back or kept, never replaced; only a dead one gives way (#428)'

export const check = async () => {
  // Out of reach, then back: the app opens by itself with the same cellar.
  const outOfReach = withApp({ account: 'guest' }, async (page) => {
    const sent = countSignIns(page)
    await welcomeWithSaved(page)
    const saved = await savedRefreshToken(page)
    assert.ok(saved)
    for (const button of WAYS_IN) await expectNotice(page, button, RECONNECTING)
    assert.equal(await savedRefreshToken(page), saved)
    await page.context().setOffline(false)
    await skipAhead(page, 90_000)
    await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
    await page.getByText('Barolo Riserva').first().waitFor()
    assert.deepEqual(sent, [])
  })
  // The server answers, but not about the session: kept, whatever the refusal.
  const refused = [{ status: 503, body: {} }, { status: 429, body: { message: 'Too many requests' } }, { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }, { status: 403, body: { message: 'blocked by network policy' } }].map(async (answer) => {
    let refuse = null
    await withApp({ account: 'guest', routes: { [TOKEN]: () => refuse ?? { status: 200, body: createBackend({ account: 'guest' }).session() } } }, async (page) => {
      const sent = countSignIns(page)
      await welcomeWithSaved(page)
      const saved = await savedRefreshToken(page)
      assert.ok(saved)
      refuse = answer
      await page.context().setOffline(false)
      await expectNotice(page, WAYS_IN[2], RECONNECTING)
      assert.equal(await savedRefreshToken(page), saved, `kept after a ${answer.status}`)
      // One tap once the server is well again.
      refuse = null
      await skipAhead(page, 90_000)
      await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
      assert.deepEqual(sent, [])
    })
  })
  // Dead: the same tap carries on and makes a guest.
  let dead = false
  const gone = withApp({ account: 'guest', routes: { [TOKEN]: () => (dead ? { status: 400, body: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' } } : { status: 200, body: createBackend({ account: 'guest' }).session() }) } }, async (page) => {
    const sent = countSignIns(page)
    await welcomeWithSaved(page)
    dead = true
    await page.context().setOffline(false)
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
    assert.deepEqual(sent, ['/auth/v1/signup'])
  })
  await Promise.all([outOfReach, ...refused, gone])
}
