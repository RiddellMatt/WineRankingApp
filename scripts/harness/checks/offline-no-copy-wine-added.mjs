import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { NO_COPY, later, looks, reopenLater, savedCopy, segments, tab, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'no copy on the phone and a wine added: it shows, with no count, limit, badge, rank or stats as fact, and the whole cellar is back online (#452, fix round 1)'

export const check = async () => {
  await Promise.all(looks.map((look) => withApp({ account: 'free', tabBar: 'ios', ...look }, async (page) => {
    const name = Object.values(look).join(' ')
    await page.evaluate(() => addEventListener('pagehide', () => { for (const key of Object.keys(localStorage)) if (key.includes('cellar-cache')) localStorage.removeItem(key) }))
    await page.addInitScript(() => {
      window.toastsSeen = []
      new MutationObserver(() => { for (const toast of document.querySelectorAll('.toast')) if (!window.toastsSeen.includes(toast.innerText)) window.toastsSeen.push(toast.innerText) }).observe(document, { childList: true, subtree: true })
    })
    await reopenLater(page)
    await typeWine(page, 'Lone Gamay')
    await page.locator('.wine-form-submit').click()
    await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
    await later(1500)
    assert.equal(await page.locator('.rank-reveal-panel').count(), 0, `${name}: no place among wines it can't see`)
    await tab(page, 'Cellar')
    await page.locator('.wine-name').filter({ hasText: 'Lone Gamay' }).waitFor()
    await page.locator('.cellar-load-error').filter({ hasText: NO_COPY }).waitFor()
    assert.deepEqual(await segments(page), ['Tried', 'Want to try'], name)
    assert.doesNotMatch(await page.locator('.content').innerText(), /\b\d+ wines?\b|\/20|\bfree\b|unlocked|#1/i, name)
    assert.doesNotMatch((await page.evaluate(() => window.toastsSeen)).join('\n'), /unlocked|XP|First Pour|badge/i, name)
    await tab(page, 'Stats')
    await page.getByText(NO_COPY).waitFor()
    await tab(page, 'More')
    await later(500)
    assert.doesNotMatch(await page.locator('.content').innerText(), /\b[01] wines?\b|1 of 20|First Pour/i, name)
    assert.equal(await savedCopy(page), null, name)
    await tab(page, 'Cellar')
    await page.context().setOffline(false)
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
    await page.waitForFunction((count) => document.body.innerText.includes(`Tried (${count})`), FREE_WINE_LIMIT + 1, { timeout: 20_000 })
  })))
}
