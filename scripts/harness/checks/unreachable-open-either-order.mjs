import assert from 'node:assert/strict'
import { OFFLINE_CELLAR, PROFILES, SETTINGS, TOKEN, UNREACHABLE_CELLAR, shownCellar, withApp } from '../check-helpers.mjs'

export const name = "connected but out of reach, with a token that still holds: never \"You're offline\", whether sign-in or the cellar fails first (#858)"

const FAILURES = { dropped: null, 'a 500': { status: 500, body: { message: 'down' } }, 'a Wi-Fi sign-in page': { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>Sign in to the Wi-Fi</html>' } }

/** Every line the cellar shows from the first frame, even for a moment. */
const watchLines = (page) => page.addInitScript(() => {
  window.cellarLines = []
  new MutationObserver(() => {
    const line = document.querySelector('.cellar-load-error .load-error-message')?.textContent
    if (line && window.cellarLines.at(-1) !== line) window.cellarLines.push(line)
  }).observe(document, { childList: true, subtree: true, characterData: true })
})

/** One phone whose requests to sign-in and to the cellar are each held until this check fails or answers them. */
async function onPhone(run) {
  const parts = { signIn: [SETTINGS, TOKEN], data: [PROFILES, '/rest/v1/wines'] }
  const now = { signIn: undefined, data: undefined }
  const waiting = { signIn: [], data: [] }
  const routes = Object.fromEntries(Object.entries(parts).flatMap(([part, paths]) => paths.map((path) => [path, () => (now[part] === 'held' ? new Promise((resolve) => waiting[part].push(resolve)) : now[part])])))
  /** From now on this part answers so, and what was held gets that answer. `null` drops it, undefined works. */
  const answer = (part, how) => {
    now[part] = how
    if (how !== 'held') for (const resolve of waiting[part].splice(0)) resolve(how)
  }
  await withApp({ account: 'free', routes }, async (page) => {
    await watchLines(page)
    const cellar = await shownCellar(page)
    await run(page, answer, cellar)
  })
}

const line = (page, words) => page.locator('.cellar-load-error').filter({ hasText: words })
const lines = (page) => page.evaluate(() => window.cellarLines)

export const check = async () => {
  const orders = Object.entries(FAILURES).flatMap(([what, failure]) => ['signIn', 'data'].map((first) => ({ what, failure, first })))
  await Promise.all([
    ...orders.map(({ what, failure, first }) => onPhone(async (page, answer, cellar) => {
      const said = `${what}, ${first} fails first`
      const last = first === 'data' ? 'signIn' : 'data'
      answer(first, failure)
      answer(last, 'held')
      await page.reload()
      assert.equal(await page.evaluate(() => navigator.onLine), true, 'the phone has a connection')
      await line(page, UNREACHABLE_CELLAR).waitFor({ timeout: 20_000 })
      const failed = page.waitForEvent(failure ? 'requestfinished' : 'requestfailed')
      answer(last, failure)
      await failed
      await page.waitForTimeout(1000)
      assert.deepEqual([await lines(page), await shownCellar(page)], [[UNREACHABLE_CELLAR], cellar], said)
    })),
    // Every request at once, in whatever order they fail.
    onPhone(async (page, answer, cellar) => {
      for (const part of ['signIn', 'data']) answer(part, null)
      await page.reload()
      await line(page, UNREACHABLE_CELLAR).waitFor({ timeout: 20_000 })
      assert.deepEqual([await lines(page), await shownCellar(page)], [[UNREACHABLE_CELLAR], cellar], 'everything dropped')
    }),
    // Opened without signal; it comes back, but the account doesn't.
    onPhone(async (page, answer, cellar) => {
      await page.context().setOffline(true)
      await page.reload()
      await line(page, OFFLINE_CELLAR).waitFor()
      for (const part of ['signIn', 'data']) answer(part, 'held')
      await page.context().setOffline(false)
      // Before the check of the connection gives up (8 seconds), which would change the line anyway.
      await line(page, UNREACHABLE_CELLAR).waitFor({ timeout: 6000 })
      assert.deepEqual([await lines(page), await shownCellar(page)], [[OFFLINE_CELLAR, UNREACHABLE_CELLAR], cellar], 'back online')
    }),
    // Signed in, and only the cellar fails: "Try again" clears the line once it loads.
    onPhone(async (page, answer, cellar) => {
      answer('data', null)
      await page.reload()
      await line(page, UNREACHABLE_CELLAR).waitFor({ timeout: 20_000 })
      answer('data', undefined)
      await page.getByRole('button', { name: 'Try again' }).click()
      await line(page, UNREACHABLE_CELLAR).waitFor({ state: 'detached' })
      assert.deepEqual([await lines(page), await shownCellar(page)], [[UNREACHABLE_CELLAR], cellar], 'try again')
    }),
  ])
}
