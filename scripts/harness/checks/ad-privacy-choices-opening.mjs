import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { later, looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'Ad privacy choices says "Opening…" from the tap, in the same room, ignores more taps, and is called off by leaving More (#558)'

export const check = async () => {
  const row = (page) => page.getByRole('button', { name: /^Ad privacy choices/ })
  const forms = (page) => page.evaluate(() => window.harnessPhone.privacyForms)
  const busy = async (page) => [await row(page).getAttribute('aria-busy'), (await row(page).innerText()).includes('Opening…')]
  await Promise.all(looks.map((look) => withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED', tabBar: 'ios', ...look }, async (page) => {
    const name = Object.values(look).join(' ')
    await tab(page, 'More')
    await row(page).waitFor()
    await page.locator('.content').evaluate((content) => content.scrollTo(0, content.scrollHeight))
    const before = await row(page).boundingBox()
    assert.deepEqual(await busy(page), [null, false], name)
    await row(page).click()
    assert.deepEqual(await busy(page), ['true', true], name)
    assert.deepEqual(await row(page).boundingBox(), before, `${name}: it moved`)
    await assertClearOfTabBar(row(page))
    for (let i = 0; i < 3; i++) await row(page).click({ force: true })
    assert.equal(await forms(page), 1, name)
    await page.evaluate(() => window.harnessPhone.endPrivacyForm())
    await page.locator('.settings-menu-row[aria-busy]').waitFor({ state: 'detached' })
  })))
  await Promise.all([
    // The launch's check never finishes, so Google isn't asked for the form yet: leaving More calls it off.
    withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
      await page.addInitScript(() => { window.harnessPhone.consentAnswer = new Promise((resolve) => { window.answerConsent = resolve }) })
      await page.reload()
      await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
      await tab(page, 'More')
      await row(page).waitFor({ timeout: 15_000 })
      await row(page).click()
      assert.deepEqual(await busy(page), ['true', true])
      await tab(page, 'Cellar')
      await page.evaluate(() => window.answerConsent())
      await later(1000)
      assert.deepEqual([await forms(page), await page.locator('.toast').count()], [0, 0])
      await tab(page, 'More')
      assert.deepEqual(await busy(page), [null, false])
    }),
    // Google's form never comes: the next tap after the limit says so, and the one after that tries again.
    withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
      await page.addInitScript(() => {
        const real = window.setTimeout
        window.setTimeout = (run, ms, ...args) => real(run, ms === 30_000 ? 1000 : ms, ...args)
      })
      await page.reload()
      await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
      await tab(page, 'More')
      await row(page).click()
      await later(1500)
      assert.deepEqual([await busy(page), await page.locator('.toast').count()], [['true', true], 0])
      await row(page).click({ force: true })
      await page.locator('.toast').filter({ hasText: "Couldn't open privacy choices. Try again." }).waitFor({ timeout: 3000 })
      assert.deepEqual([await busy(page), await forms(page)], [[null, false], 1])
      await row(page).click()
      assert.equal(await forms(page), 2)
    }),
  ])
}
