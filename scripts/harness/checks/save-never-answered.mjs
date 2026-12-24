import assert from 'node:assert/strict'
import { later, outbox, savedUser, tab, typeWine, watchSends, withApp } from '../check-helpers.mjs'

export const name = 'save: one that is never answered is given up after 12 seconds, kept on the phone and sent again, once (#525)'

export const check = async () => {
  await Promise.all(['pro', 'guest'].map(async (account) => {
    const posts = []
    const hang = (request) => (request.method === 'POST' && posts.push([request.body].flat()[0].id) === 1 ? new Promise(() => {}) : undefined)
    await withApp({ account, routes: { '/rest/v1/wines': hang } }, async (page) => {
      await page.waitForLoadState('networkidle')
      await watchSends(page)
      await typeWine(page, 'No Answer')
      await page.locator('.wine-form-submit').click()
      const form = page.locator('.wine-form-modal')
      await form.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 1500 })
      assert.notEqual(await form.locator('.wine-form-body').getAttribute('inert'), null, `${account}: typing now would be lost`)
      assert.deepEqual(await outbox(page, await savedUser(page)), ['upsert No Answer'], `${account}: not on the phone while it waits`)
      await form.waitFor({ state: 'detached', timeout: 15_000 })
      await page.locator('.toast').filter({ hasText: 'Saved on this phone.' }).waitFor({ timeout: 2000 })
      assert.deepEqual(await page.evaluate(() => window.cancelled), ['wines'], `${account}: still out`)
      // Sent again after 5 seconds, as the same wine.
      await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
      assert.deepEqual([posts.length, new Set(posts).size], [2, 1], account)
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await later(1500)
      assert.equal(await page.evaluate(() => window.pointsSaid.length), 1, `${account}: points`)
      await page.reload()
      await page.waitForLoadState('networkidle')
      await tab(page, 'Cellar')
      assert.equal(await page.locator('.wine-list .wine-name').filter({ hasText: 'No Answer' }).count(), 1, account)
    })
  }))
  // Closed by force during the wait: the next launch sends it, once.
  const posts = []
  const hang = (request) => (request.method === 'POST' && posts.push([request.body].flat()[0].id) === 1 ? new Promise(() => {}) : undefined)
  await withApp({ account: 'pro', routes: { '/rest/v1/wines': hang } }, async (page) => {
    await page.waitForLoadState('networkidle')
    await typeWine(page, 'Closed Early')
    await page.locator('.wine-form-submit').click()
    await later(1500)
    await page.reload()
    await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
    await page.waitForLoadState('networkidle')
    await tab(page, 'Cellar')
    assert.equal(await page.locator('.wine-list .wine-name').filter({ hasText: 'Closed Early' }).count(), 1)
    assert.deepEqual([posts.length, new Set(posts).size], [2, 1])
  })
}
