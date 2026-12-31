/**
 * Waits for checks that read or acted before the app was ready on a busy machine
 * (#556). `welcomeWithSaved` and `loadedCellar`'s wait belong in check-helpers.mjs,
 * whose other users still have the race.
 */
import { shownCellar } from './check-helpers.mjs'
import { expireSession } from './index.mjs'

/**
 * As `welcomeWithSaved`, but the saved account goes back only once the launch is
 * over. The welcome screen can show while the launch's connection check is still
 * on its way, and its failure then opens whatever account is stored by then: the
 * welcome screen was replaced by the cellar under the check.
 */
export async function welcomeWithSaved(page) {
  await expireSession(page)
  const [key, saved] = await page.evaluate(() => {
    const name = Object.keys(localStorage).find((stored) => stored.endsWith('-auth-token'))
    const value = localStorage.getItem(name)
    localStorage.removeItem(name)
    return [name, value]
  })
  await page.context().setOffline(true)
  const checked = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/auth/v1/settings'))
  await page.reload()
  await Promise.all([checked, page.locator('.auth-choices').waitFor()])
  await page.evaluate(([name, value]) => localStorage.setItem(name, value), [key, saved])
}

/** `shownCellar`, once a wine is listed: the tabs and the counts show before the cellar is read. */
export async function loadedCellar(page) {
  await page.locator('.wine-list .wine-name').first().waitFor()
  return shownCellar(page)
}

/**
 * Closes the app, on a blank page that keeps its storage, and returns how to open it
 * again. On a busy machine the first launch can still have its second profile read to
 * make when `openApp` returns: made after `held.at`, that read was the one held, and
 * not one of the launch under test (#908, as in plan-paid-survives-restarted-load).
 */
export async function closeApp(page) {
  const app = page.url()
  const blank = new URL('/closed', app).href
  await page.route(blank, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await page.goto(blank)
  return () => page.goto(app)
}
