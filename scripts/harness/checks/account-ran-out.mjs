import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { createBackend, SECOND_USER_ID } from '../backend.mjs'
import { DEAD, TOKEN, deleteWine, fillEmail, later, notice, outbox, recordData, renewing, reopenLater, savedCopy, segments, submit, text, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'a signed-in account that ran out: said plainly, and what was queued goes up only when the same account signs in again (#452 B17, B19)'

export const check = async () => {
  await Promise.all([false, true].flatMap((queued) => [false, true].map(async (other) => {
    let dead = false
    const routes = renewing(() => (dead ? DEAD : undefined))
    const { session } = createBackend({ account: 'free' })
    if (!other) routes[TOKEN] = ({ url, body }) => (url.searchParams.get('grant_type') === 'password' ? { status: 200, body: session() } : dead && body.refresh_token ? DEAD : undefined)
    await withApp({ account: 'free', emailAccount: other ? 'signed-out' : null, routes }, async (page) => {
      await reopenLater(page)
      if (queued) await deleteWine(page, 'Whispering Angel')
      const sent = recordData(page)
      dead = true
      await page.context().setOffline(false)
      await page.locator('.auth-notice p').waitFor({ timeout: 60_000 })
      assert.equal(await notice(page), queued
        ? 'Your sign-in ran out. Sign in again. Changes you made offline are saved on this phone and are sent when you sign back in to this account.'
        : 'Your sign-in ran out. Sign in again.')
      assert.deepEqual(whatOf(sent), [])
      dead = false
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      await later(3000)
      const deletes = whatOf(sent).filter((what) => what.startsWith('DELETE'))
      if (other) {
        assert.deepEqual([deletes, (await outbox(page)).length], [[], queued ? 1 : 0], 'never to another account')
        assert.doesNotMatch(await text(page), /Barolo|Bring your wines/)
        assert.equal(await savedCopy(page, SECOND_USER_ID), '[]')
      } else {
        assert.equal(deletes.length, queued ? 1 : 0)
        assert.equal((await segments(page))[0], `Tried (${queued ? FREE_WINE_LIMIT - 1 : FREE_WINE_LIMIT})`)
      }
    })
  })))
}
