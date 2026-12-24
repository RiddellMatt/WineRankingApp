import assert from 'node:assert/strict'
import { NO_COPY, OFFLINE_CELLAR, WAYS_IN, later, launchOf, looks, reopenLater, savedCopy, segments, tab, tap, text, watchLaunch, withApp } from '../check-helpers.mjs'

export const name = 'no copy on the phone: said plainly, with no example cellar, counts or "nothing yet"; a cellar that is really empty shows its usual start (#452 B5)'

export const check = async () => {
  await Promise.all(looks.map((look) => withApp({ account: 'free', tabBar: 'ios', ...look }, async (page) => {
    const name = Object.values(look).join(' ')
    await watchLaunch(page)
    await page.evaluate(() => addEventListener('pagehide', () => { for (const key of Object.keys(localStorage)) if (key.includes('cellar-cache')) localStorage.removeItem(key) }))
    await reopenLater(page)
    await page.locator('.cellar-load-error').filter({ hasText: NO_COPY }).waitFor()
    for (const segment of [0, 1]) {
      await page.locator('.cellar-segment-btn').nth(segment).click()
      assert.deepEqual(await segments(page), ['Tried', 'Want to try'], name)
      assert.doesNotMatch(await text(page), /nothing|first wine|\b0 wines|example/i, name)
    }
    await tab(page, 'Stats')
    await page.getByText(NO_COPY).waitFor()
    assert.deepEqual((await launchOf(page)).seen, ['.cellar-load-error'], name)
    assert.equal(await savedCopy(page), null, 'an unknown cellar is not saved as an empty one')
  })))
  await withApp({ account: 'signed-out' }, async (page) => {
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor()
    const close = page.getByRole('button', { name: /^(Close|Skip|Not now)/ })
    await later(1500)
    if (await close.count()) await close.first().click()
    assert.equal(await savedCopy(page), '[]')
    const online = await page.locator('.content').innerText()
    await reopenLater(page)
    await page.locator('.cellar-load-error').filter({ hasText: OFFLINE_CELLAR }).waitFor()
    const offline = (await page.locator('.content').innerText()).replace(OFFLINE_CELLAR, '').replace('Try again', '')
    assert.equal(offline.replace(/\s+/g, ' ').trim(), online.replace(/\s+/g, ' ').trim(), 'the same start as online')
  })
}
