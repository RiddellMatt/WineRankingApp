import assert from 'node:assert/strict'
import { later, typeWine, withApp } from '../check-helpers.mjs'

export const name = "save: a new wine's badge is announced once, whatever else changes while it is on its way (#525)"

export const check = async () => {
  await Promise.all(['a favourite meanwhile', 'the first progress sync meanwhile'].map(async (meanwhile) => {
    const events = []
    let posts = 0
    const sync = meanwhile.includes('sync')
    const sent = Promise.withResolvers()
    let asked = 0
    let hold = false
    const routes = {
      '/rest/v1/activity_events': (request) => {
        if (request.method === 'POST') events.push(...[request.body].flat().filter((row) => row.event_type === 'badge_unlock').map((row) => `${row.payload.badge_id} ${row.payload.tier}`))
        return undefined
      },
      // The first wine sent is the new one.
      '/rest/v1/wines': (request) => (request.method === 'POST' && posts++ === 0 ? later(2500) : undefined),
      // The first progress sync asks this (the second time it is asked) and then reads the cellar: held until the save is out.
      ...(sync ? { '/rest/v1/profiles': (request) => (request.url.search.includes('select=progress_generation') && hold && ++asked === 2 ? sent.promise : undefined) } : {}),
    }
    await withApp({ account: 'pro', routes }, async (page) => {
      if (sync) {
        // Opened again, so the sync is still on its way when the wine is saved.
        await page.waitForLoadState('networkidle')
        hold = true
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(1500)
      }
      await page.evaluate(() => {
        const seen = new WeakSet()
        window.badgeToasts = []
        new MutationObserver(() => {
          for (const toast of document.querySelectorAll('.badge-toast')) {
            if (seen.has(toast)) continue
            seen.add(toast)
            window.badgeToasts.push(toast.querySelector('.badge-toast-title').textContent)
          }
        }).observe(document, { childList: true, subtree: true })
      })
      if (!sync) await page.waitForLoadState('networkidle')
      if (sync) await typeWine(page, 'Twenty Fifth')
      else {
        // From Want to try, so the cellar is behind the form: no tab tap leaves a save (#657).
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.getByRole('button', { name: 'Mark as tried' }).first().click()
        await page.locator('.wine-form-submit').waitFor()
      }
      await page.locator('.wine-form-submit').click()
      if (sync) {
        assert.equal(asked, 2, 'the sync is waiting')
        sent.resolve()
      }
      if (!sync) {
        // The form covers the app, so the segment and the card behind it are pressed from the page.
        await page.locator('.cellar-segment-btn').nth(0).evaluate((button) => button.click())
        await page.locator('.wine-list [aria-label*="avorite "]').first().evaluate((button) => button.click())
        await later(300)
        assert.equal(await page.locator('.wine-form-modal').count(), 1, 'pressed while the save was out')
        assert.equal(posts, 2, 'the favourite was sent meanwhile')
      }
      await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 12_000 })
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await later(2000)
      const toasts = await page.evaluate(() => window.badgeToasts)
      assert.equal(toasts.filter((title) => title.includes('First Pour')).length, 1, `${meanwhile}: toasts ${JSON.stringify(toasts)}`)
      assert.equal(events.filter((event) => event.startsWith('first_pour')).length, 1, `${meanwhile}: feed ${JSON.stringify(events)}`)
      assert.equal(new Set(events).size, events.length, `${meanwhile}: told twice`)
    })
  }))
}
