import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { later, looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'Ad privacy choices is in More only when Google requires it, on every plan: it fits, arrives without a jump, opens one form and says why when it cannot (#558, criteria 7 to 10)'

export const check = async () => {
  const row = (page) => page.getByRole('button', { name: /^Ad privacy choices/ })
  const forms = (page) => page.evaluate(() => window.harnessPhone.privacyForms)
  const labels = (page) => page.locator('#settings-group-help').locator('xpath=..').locator('.settings-menu-row-label').allInnerTexts()
  await Promise.all(['guest', 'free', 'pro'].flatMap((account) => ['REQUIRED', 'NOT_REQUIRED', 'UNKNOWN'].map((privacyOptions) => withApp({ account, phone: 'android', privacyOptions }, async (page) => {
    await tab(page, 'More')
    await page.getByRole('link', { name: 'Privacy policy' }).waitFor()
    assert.deepEqual((await labels(page)).slice(-2), privacyOptions === 'REQUIRED' ? ['Privacy policy', 'Ad privacy choices'] : ['Terms of use', 'Privacy policy'], `${account} ${privacyOptions}`)
  }))))
  await withApp({ account: 'free' }, async (page) => {
    await tab(page, 'More')
    await page.getByRole('link', { name: 'Privacy policy' }).waitFor()
    assert.equal(await row(page).count(), 0, 'the web')
  })
  await Promise.all(looks.map((look) => withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED', tabBar: 'ios', ...look }, async (page) => {
    const name = Object.values(look).join(' ')
    await tab(page, 'More')
    await row(page).scrollIntoViewIfNeeded()
    await page.locator('.content').evaluate((content) => content.scrollTo(0, content.scrollHeight))
    await assertClearOfTabBar(row(page))
    const neighbour = await page.getByRole('link', { name: 'Privacy policy' }).boundingBox()
    const box = await row(page).boundingBox()
    assert.deepEqual([box.x, box.width, box.height >= 44], [neighbour.x, neighbour.width, true], name)
    assert.ok(await row(page).evaluate((button) => [button, ...button.querySelectorAll('span')].every((part) => part.scrollWidth <= part.clientWidth + 1 || getComputedStyle(part).display === 'inline')), `${name}: cut off`)
    assert.equal(await row(page).locator('.settings-menu-row-detail').innerText(), 'Review or change your consent for ads')
  })))
  // Google's answer is slow: the row comes while More is open, and nothing on screen moves.
  await withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
    await page.addInitScript(() => { window.harnessPhone.consentAnswer = new Promise((resolve) => { window.answerConsent = resolve }) })
    await page.reload()
    await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
    await tab(page, 'More')
    const content = page.locator('.content')
    const policy = page.getByRole('link', { name: 'Privacy policy' })
    await policy.waitFor()
    await content.evaluate((element) => element.scrollTo(0, element.scrollHeight))
    const before = [await content.evaluate((element) => element.scrollTop), (await policy.boundingBox()).y]
    assert.equal(await row(page).count(), 0)
    await page.evaluate(() => window.answerConsent())
    await row(page).waitFor()
    assert.deepEqual([await content.evaluate((element) => element.scrollTop), (await policy.boundingBox()).y], before)
    // Repeat taps open one form; closing it says nothing.
    for (let i = 0; i < 3; i++) await row(page).click({ force: true })
    await later(300)
    assert.equal(await forms(page), 1)
    await page.evaluate(() => window.harnessPhone.endPrivacyForm())
    await later(300)
    assert.equal(await page.locator('.toast').count(), 0)
    for (const [offline, words] of [[false, "Couldn't open privacy choices. Try again."], [true, 'Connect to the internet to do this.']]) {
      await page.context().setOffline(offline)
      const opened = await forms(page)
      await row(page).click()
      await page.waitForFunction((count) => window.harnessPhone.privacyForms > count, opened)
      await page.evaluate(() => window.harnessPhone.endPrivacyForm('Form failed'))
      await page.locator('.toast').filter({ hasText: words }).waitFor({ timeout: 3000 })
      assert.equal(await row(page).count(), 1, words)
    }
  })
}
