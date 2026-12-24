import assert from 'node:assert/strict'
import { ACCOUNTS, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { expireSession } from '../index.mjs'
import { PASSWORD_SIGN_IN, countEmail, fillEmail, later, savedCopy, savedUser, shownCellar, signOut, submit, text, withApp } from '../check-helpers.mjs'

export const name = 'two people on one phone: signing out offline, then in by email, shows each only their own wines (#452, #461)'

export const check = async () => {
  await Promise.all(['pro', 'signed-out'].flatMap((emailAccount) => [false, true].map((expired) => withApp({ account: 'free', emailAccount }, async (page) => {
    const first = await shownCellar(page)
    const copy = await savedCopy(page, USER_ID)
    if (expired) await expireSession(page)
    await page.context().setOffline(true)
    if (!expired) {
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      assert.deepEqual(await shownCellar(page), first)
    }
    await signOut(page)
    await page.locator('.auth-choices').waitFor({ timeout: 2000 })
    assert.equal(await savedUser(page), null)
    const sent = countEmail(page)
    await page.context().setOffline(false)
    await fillEmail(page)
    await submit(page)
    await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
    await later(1500)
    assert.deepEqual([sent, await savedUser(page), await page.locator('.toast').count()], [[PASSWORD_SIGN_IN], SECOND_USER_ID, 0])
    const own = emailAccount === 'pro' ? 24 : 0
    const seen = async () => {
      await page.locator('.tabs-dock button').first().click()
      assert.equal(JSON.parse(await savedCopy(page, SECOND_USER_ID)).length, ACCOUNTS[emailAccount].tried + ACCOUNTS[emailAccount].wishlist)
      const shown = await text(page)
      if (own) assert.match(shown, /Tried \(24\)/)
      else assert.doesNotMatch(shown, new RegExp(first.tried[0]))
      assert.doesNotMatch(shown, /Bring your wines|Upload/i)
      assert.equal(await savedCopy(page, USER_ID), copy, "the first person's copy is left alone")
    }
    await seen()
    // Launched again without signal, it is still the second person's.
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.cellar-load-error').waitFor()
    assert.equal(await savedUser(page), SECOND_USER_ID)
    await seen()
  }))))
}
