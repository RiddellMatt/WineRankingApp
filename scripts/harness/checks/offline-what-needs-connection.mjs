import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { NEEDS_CONNECTION, SETTINGS, TOKEN, later, launchOf, recordData, reopenLater, savedUser, tab, tap, text, watchLaunch, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'what needs a connection says so, sends nothing and clears nothing; Social and notifications never say there is nobody; a scan offers the basic one (#452 B8, B9, B10, B12)'

export const check = async () => {
  const refused = async (page, press) => {
    await press()
    await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
    await page.locator('.toast').getByRole('button', { name: 'Dismiss' }).click()
    await page.locator('.toast').waitFor({ state: 'detached' })
  }
  await Promise.all(['offline', 'unreachable'].flatMap((how) => ['guest', 'free', 'pro'].map(async (account) => {
    let down = false
    const fail = () => (down ? { status: 503, body: {} } : undefined)
    await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
      const name = `${account}, ${how}`
      await watchLaunch(page)
      const sent = recordData(page, { fromNextLoad: true })
      await reopenLater(page, how === 'offline' ? null : () => { down = true })
      if (account === 'guest') {
        await refused(page, () => tap(page, 'Save account'))
      } else {
        await tab(page, 'Social')
        await page.getByText("Connect to the internet to see your friends and what they're drinking.").waitFor()
        await page.getByRole('button', { name: 'Notifications' }).click()
        await page.getByText('Connect to the internet to see your notifications.').waitFor()
        assert.doesNotMatch(await text(page), /no friends|no activity|no notifications|all caught up/i, name)
        await page.keyboard.press('Escape')
      }
      await tab(page, 'Cellar')
      await refused(page, () => page.locator('.cellar-share-top button').click())
      // Sharing one wine, from its sheet.
      if (account === 'pro') {
        await page.locator('.wine-name').first().click()
        await page.locator('.wine-detail-sheet').getByRole('button', { name: /share/i }).first().click()
        await later(500)
        await refused(page, () => page.locator('.share-destination-btn').first().click())
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
      }
      // A scan that can't connect offers the one on the phone, and says nothing about signing in.
      if (account !== 'free') {
        await page.locator('.tabs-dock button').filter({ hasText: 'Add' }).evaluate((button) => button.click())
        await page.getByRole('button', { name: 'Type it in' }).click()
        const photo = await page.screenshot()
        await page.locator('.wine-form-modal input[type=file]').first().setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: photo })
        const card = page.locator('.scan-failed-card')
        await card.waitFor({ timeout: 20_000 })
        assert.match(await card.innerText(), how === 'offline' ? /You're offline[^]*Use basic scan/ : /Couldn't connect[^]*Use basic scan/, name)
        assert.doesNotMatch(await page.locator('.wine-form-modal').innerText(), /sign in/i, name)
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
      }
      // Buying, restoring and a promo code.
      if (account === 'free') {
        await page.locator('.limit-banner').getByRole('button', { name: 'Upgrade' }).click()
        const sheet = page.locator('.pro-paywall')
        await refused(page, () => sheet.locator('.pro-paywall-cta').click())
        await refused(page, () => sheet.getByRole('button', { name: 'Restore purchases' }).click())
        assert.equal(await sheet.locator('.form-error').count(), 0, name)
        await sheet.getByRole('button', { name: 'Promo code' }).click()
        if (!(await page.locator('.sub-code-row').count())) await page.locator('.content').getByRole('button', { name: 'Promo code' }).click()
        await page.getByLabel('Promo code').fill('SOMECODE')
        await refused(page, () => page.getByRole('button', { name: 'Redeem' }).click())
        assert.equal(await page.getByLabel('Promo code').inputValue(), 'SOMECODE', `${name}: the code stays`)
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
      }
      await tab(page, 'More')
      await later(300)
      if (account !== 'guest') {
        await page.locator('.content button').filter({ hasText: 'Edit profile' }).click()
        // Started without the account, the name was never read: nothing to edit or save (#564). Read first, then offline: launch-limit-no-made-up-name.
        assert.equal(await page.getByLabel('Display name').inputValue(), '', name)
        assert.equal(await page.locator('.account-hero-name').count(), 0, `${name}: no made-up name`)
        // Faded, and a tap still says why: Playwright won't click what reads as disabled unless forced.
        const save = page.getByRole('button', { name: 'Save name' })
        assert.ok(await save.isDisabled(), name)
        await refused(page, () => save.click({ force: true }))
        await refused(page, () => tap(page, 'Add photo'))
        await refused(page, () => tap(page, 'Delete account'))
        assert.equal(await page.getByRole('button', { name: 'Delete forever' }).count(), 0, `${name}: nothing to confirm yet`)
        await tab(page, 'Cellar')
        await tab(page, 'More')
        await later(300)
        if (await page.getByRole('button', { name: 'More', exact: true }).first().isVisible() && await page.getByRole('heading', { name: /Edit profile/ }).count()) await page.getByRole('button', { name: 'More', exact: true }).first().click()
        await page.locator('.content button').filter({ hasText: 'Notifications' }).click()
        await page.getByText('Connect to the internet to see and change these.').waitFor()
      }
      assert.deepEqual([whatOf(sent), await savedUser(page)], [[], USER_ID], name)
      assert.deepEqual((await launchOf(page)).seen, ['.cellar-load-error'], `${name}: no guide, quiz, ranking question or upload offer`)
    })
  })))
}
