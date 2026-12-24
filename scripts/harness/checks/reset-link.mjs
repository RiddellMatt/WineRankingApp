import assert from 'node:assert/strict'
import { createBackend, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { reopenLater, savedUser, segments, withApp } from '../check-helpers.mjs'

export const name = "a reset link: offline it changes nothing and says so; one that opens another account keeps the guest's wines for it (#452 B20)"

export const check = async () => {
  const link = `com.northline.decanti://reset-password?token_hash=abc&type=recovery`
  const { session } = createBackend({ account: 'signed-out', userId: SECOND_USER_ID })
  await withApp({ account: 'guest', emailAccount: 'signed-out', phone: 'ios', routes: { 'POST /auth/v1/verify': () => ({ status: 200, body: session() }) } }, async (page) => {
    await reopenLater(page)
    const cellar = await segments(page)
    const requests = []
    page.on('request', (request) => requests.push(new URL(request.url()).pathname))
    const open = (url) => page.evaluate((address) => window.harnessPhone.fire('appUrlOpen', { url: address }), url)
    await open(link)
    await page.locator('.toast').waitFor()
    assert.match(await page.locator('.toast').innerText(), /Couldn't reach Decanti/)
    assert.deepEqual([requests.filter((path) => path.endsWith('/verify')), await savedUser(page), await segments(page)], [[], USER_ID, cellar])
    await page.context().setOffline(false)
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
    // The same link still works now.
    await open(link)
    await page.getByRole('heading', { name: /new password/i }).waitFor()
    assert.equal(await savedUser(page), SECOND_USER_ID)
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('decanti.guest-carry-over.v1')))
    assert.deepEqual(kept.map(({ fromUserId, wines }) => [fromUserId, wines.length]), [[USER_ID, 4]])
  })
}
