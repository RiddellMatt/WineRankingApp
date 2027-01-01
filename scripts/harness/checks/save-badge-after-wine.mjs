import assert from 'node:assert/strict'
import { later, tab, withApp } from '../check-helpers.mjs'

export const name = 'save: a badge is stored after the wine that earned it, sent directly or from the queue, with one feed entry and nothing refused (#395)'

export const check = async () => {
  await Promise.all(['direct', 'queued'].map(async (how) => {
    // As the server counts Curator: wishlist wines that have arrived. The guest starts with one.
    const arrived = new Set()
    const tiers = new Map()
    const entries = []
    let refused = 0
    const routes = {
      'POST /rest/v1/wines': async ({ body }) => {
        await later(1500)
        for (const row of [body].flat()) if (row.status === 'wishlist') arrived.add(row.id)
        return undefined
      },
      'GET /rest/v1/user_badge_tiers': () => ({ status: 200, headers: {}, body: [...tiers.values()] }),
      'POST /rest/v1/user_badge_tiers': ({ body }) => {
        const rows = [body].flat()
        if (rows.some((row) => row.badge_id === 'curator') && 1 + arrived.size < 3) {
          refused++
          return { status: 400, headers: {}, body: { code: 'P0001', message: 'Badge tier is ahead of this cellar.', details: null, hint: null } }
        }
        for (const row of rows) tiers.set(row.badge_id, row)
        return undefined
      },
      'POST /rest/v1/activity_events': ({ body }) => {
        entries.push(...[body].flat().map(({ payload }) => `${payload.badge_id ?? payload.journey_id} ${payload.tier}`))
        return undefined
      },
    }
    await withApp({ account: 'guest', routes }, async (page) => {
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => {
        window.errorsSeen = []
        new MutationObserver(() => {
          for (const toast of document.querySelectorAll('.toast-error')) window.errorsSeen.push(toast.textContent)
        }).observe(document, { childList: true, subtree: true })
      })
      const addToWishlist = async (wine) => {
        await tab(page, 'Add')
        await page.getByRole('button', { name: 'Want to try', exact: true }).click()
        await page.getByRole('button', { name: 'Type it in' }).click()
        await page.getByPlaceholder('e.g. Barolo Riserva').fill(wine)
        await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
        await page.locator('.wine-form-submit').click()
        await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 12_000 })
      }
      await addToWishlist('Second Wish')
      if (how === 'queued') await page.context().setOffline(true)
      await addToWishlist('Third Wish')
      await page.locator('.badge-toast', { hasText: 'Curator' }).waitFor({ timeout: 5000 })
      if (how === 'queued') {
        await later(1000)
        await page.context().setOffline(false)
      }
      for (const end = Date.now() + 40_000; !entries.includes('curator bronze') && Date.now() < end; ) await later(200)
      await later(2500)
      assert.equal(arrived.size, 2, `${how}: both wines arrived`)
      assert.equal(tiers.get('curator')?.tier, 'bronze', `${how}: Curator is stored; refused ${refused} times`)
      assert.deepEqual(entries.filter((entry) => entry.startsWith('curator')), ['curator bronze'], how)
      if (how === 'direct') assert.equal(refused, 0, 'nothing was sent ahead of the wine')
      // Offline, the wine's own message is the only one.
      const errors = (await page.evaluate(() => window.errorsSeen)).filter((text) => how === 'direct' || !text.startsWith('Saved on this phone.'))
      assert.deepEqual(errors, [], `${how}: no error about the badge`)
    })
  }))
}
