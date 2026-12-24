import assert from 'node:assert/strict'
import { createBackend, SECOND_USER_ID } from '../backend.mjs'
import { DOWN, LEFT, PROFILES, SIGN_UP, WAYS_IN, fillEmail, isPro, later, renewing, savedUser, submit, tap, waitToLeave, welcomeWithSaved, withApp } from '../check-helpers.mjs'

export const name = 'plan: a free or guest person who comes in after a Pro member left through "Use another account" doesn\'t get Pro (#452, #462)'

export const check = async () => {
  // Their profile answers free, or not at all: then the phone has only the plan it saved.
  await Promise.all(['free', 'guest'].flatMap((who) => [false, true].map(async (down) => {
    const name = `${who}, profile ${down ? 'down' : 'answering'}`
    const theirs = (request) => Buffer.from(request.headers.authorization?.split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID)
    const routes = { ...renewing(() => ({ status: 503, body: {} })), [PROFILES]: (request) => (down && theirs(request) ? DOWN : undefined) }
    // "Try it first" after leaving: a guest account that isn't the first person's.
    if (who === 'guest') {
      routes[SIGN_UP] = () => {
        const session = createBackend({ account: 'signed-out', userId: SECOND_USER_ID }).session()
        return { status: 200, body: { ...session, user: { ...session.user, email: '', is_anonymous: true, app_metadata: {} } } }
      }
    }
    await withApp({ account: 'pro', emailAccount: who === 'free' ? 'free' : 'signed-out', routes }, async (page) => {
      await isPro(page)
      await welcomeWithSaved(page)
      if (who === 'free') await fillEmail(page)
      const comeIn = () => (who === 'free' ? submit(page) : tap(page, WAYS_IN[2]))
      await page.context().setOffline(false)
      await comeIn()
      await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
      const leave = await waitToLeave(page)
      await leave.click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
      // Every plan the Stats tab is ever drawn with from here.
      await page.evaluate(() => {
        window.statsSeen = []
        new MutationObserver(() => {
          const tab = document.querySelector('.tabs-dock [aria-label^="Stats"]')?.ariaLabel
          if (tab && window.statsSeen.at(-1) !== tab) window.statsSeen.push(tab)
        }).observe(document, { childList: true, subtree: true, attributes: true })
      })
      await comeIn()
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      await later(1500)
      assert.equal(await savedUser(page), SECOND_USER_ID, name)
      assert.deepEqual(await page.evaluate(() => window.statsSeen), ['Stats (Pro feature)'], name)
      await page.context().setOffline(true)
      await page.reload()
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    })
  })))
}
