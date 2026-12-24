import assert from 'node:assert/strict'
import { DOWN, NEEDS_CONNECTION, PROFILES, SETTINGS, TOKEN, UNREACHABLE_CELLAR, goOnline, later, looks, missedMember, openEditProfile, skipAhead, tab, withApp } from '../check-helpers.mjs'

export const name = 'launch limit: with no profile read, Edit profile shows no made-up name and saves nothing (#564 gap 3, criterion 3)'

export const check = async () => {
  await Promise.all(looks.flatMap((look) => ['asking the store', 'failed read'].map((how) => missedMember(look, async (page, store, server) => {
    const where = `${how} ${Object.values(look).join(' ')}`
    let saves = 0
    page.on('request', (request) => (saves += request.method() === 'PATCH' && request.url().includes(PROFILES) ? 1 : 0))
    const failed = how === 'failed read'
    if (failed) server.down = DOWN
    await page.reload()
    if (!failed) await store.asked(1)
    const name = await openEditProfile(page)
    if (failed) await later(2000)
    const save = page.getByRole('button', { name: 'Save name' })
    assert.deepEqual([await name.inputValue(), await save.isDisabled()], ['', true], where)
    // Neither the heading nor the field offers a name, or looks like it takes one.
    assert.deepEqual(await page.evaluate(() => {
      const field = document.querySelector('.account-profile-form input')
      return [document.querySelector('.account-hero-name'), field.placeholder, getComputedStyle(field).opacity]
    }), [null, '', '0.5'], where)
    await name.focus()
    await page.keyboard.type('Typed too soon')
    await page.keyboard.press('Enter')
    await later(500)
    assert.deepEqual([await name.inputValue(), saves], ['', 0], where)
    const { fits, tall } = await save.evaluate((button) => ({ fits: button.scrollWidth <= button.clientWidth + 1, tall: button.getBoundingClientRect().height }))
    assert.ok(fits, `${where}: ${tall}`)
    // Read at last: the real name, and it can be saved.
    if (failed) {
      server.down = undefined
      await goOnline(page)
      await store.asked(1)
    }
    await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
    await name.fill('Harper N')
    await save.click()
    await page.getByText('Display name saved.').waitFor()
    assert.equal(saves, 1, where)
    // Without a connection, a name that was read can be typed over: saving says why not, and keeps it.
    await page.context().setOffline(true)
    await later(500)
    await name.fill('Someone Else')
    await save.click()
    await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
    assert.deepEqual([await name.inputValue(), saves], ['Someone Else', 1], where)
  }))))
  // The phone is online but the server can't be reached, after the name was read: refused the same way.
  await Promise.all(['free', 'pro'].map(async (account) => {
    let down = false
    const fail = () => (down ? { status: 503, body: {} } : undefined)
    await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
      let saves = 0
      page.on('request', (request) => (saves += request.method() === 'PATCH' && request.url().includes(PROFILES) ? 1 : 0))
      await openEditProfile(page)
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
      down = true
      await skipAhead(page, 25 * 3_600_000)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await tab(page, 'Cellar')
      await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 45_000 })
      const name = await openEditProfile(page)
      await name.fill('Someone Else')
      await page.getByRole('button', { name: 'Save name' }).click()
      await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
      assert.deepEqual([await name.inputValue(), saves], ['Someone Else', 0], account)
    })
  }))
}
