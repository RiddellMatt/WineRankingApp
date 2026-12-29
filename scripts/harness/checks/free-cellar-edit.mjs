import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../../src/config.ts'
import { ACCOUNTS } from '../backend.mjs'
import { NAME_21, fillOutbox, later, looks, outbox, saveWine, segments, tab, wineCard, withApp } from '../check-helpers.mjs'

export const name = 'a free account past the cap can edit, favorite and pour the wines it has, online and off, and still can\'t add one (#581, criteria 1 to 5)'

const OVER = FREE_WINE_LIMIT + 1
const FULL = { status: 400, body: { code: '23514', message: 'Free cellar is full.' } }

export const check = async () => {
  ACCOUNTS.pastCap = { ...ACCOUNTS.free, tried: OVER }
  try {
    await Promise.all(looks.filter(({ theme, textScale }) => theme === 'red' && textScale === 100).map(async (look) => {
      const updates = []
      const routes = {
        // The database without the new migration: an upsert of any tried wine is refused past the cap.
        'POST /rest/v1/wines': ({ body }) => ([body].flat().some((row) => row.status === 'tried') ? FULL : undefined),
        'PATCH /rest/v1/wines': ({ body }) => void updates.push(body.name),
      }
      await withApp({ ...look, account: 'pastCap', routes }, async (page) => {
        const paywall = page.locator('.pro-paywall')
        const rename = async (from, to) => {
          await wineCard(page, from).locator('.wine-name').click()
          await page.locator('.wine-detail-edit').click()
          await page.getByPlaceholder('e.g. Barolo Riserva').fill(to)
          await saveWine(page)
        }
        const heart = (wine) => page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${wine}`) }).first()
        const noPaywall = async (what) => assert.equal(await paywall.count(), 0, `${what}: the upgrade sheet`)

        await rename('Catena Malbec', 'Edited Malbec')
        await later(1000)
        await noPaywall('edit')
        const liked = await heart('Tignanello').getAttribute('aria-pressed')
        await heart('Tignanello').click()
        await later(1000)
        await noPaywall('favorite')
        await wineCard(page, 'Sancerre').locator('.wine-name').click()
        await page.getByRole('button', { name: 'Had it again' }).click()
        await page.getByText('Tried 2 times').waitFor()
        await later(1000)
        await noPaywall('had it again')
        assert.deepEqual([updates, await outbox(page)], [['Edited Malbec', 'Tignanello', 'Sancerre'], []])

        // Still there once the cellar comes from the account again.
        await page.reload()
        await wineCard(page, 'Edited Malbec').waitFor()
        assert.notEqual(await heart('Tignanello').getAttribute('aria-pressed'), liked, 'the favorite after a reload')
        await wineCard(page, 'Sancerre').locator('.wine-name').click()
        await page.getByText('Tried 2 times').waitFor()
        await page.reload()

        await wineCard(page, 'Edited Malbec').waitFor()
        await page.context().setOffline(true)
        await page.locator('.offline-banner').waitFor()
        await rename('Edited Malbec', 'Offline Malbec')
        assert.deepEqual(await outbox(page), ['upsert Offline Malbec'])
        await page.evaluate(() => {
          window.said = []
          new MutationObserver(() => {
            for (const toast of document.querySelectorAll('.toast')) window.said.push(toast.textContent)
          }).observe(document, { childList: true, subtree: true })
        })
        await page.context().setOffline(false)
        await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.startsWith('decanti.cellar-outbox')), null, { timeout: 15_000 })
        await later(1500)
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit|couldn't be saved/)
        await page.reload()
        await wineCard(page, 'Offline Malbec').waitFor()

        // From the wishlist: the upgrade sheet, and still there.
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.getByRole('button', { name: /Mark as tried/ }).first().click()
        await paywall.filter({ hasText: 'Your cellar is full' }).waitFor()
        await page.reload()
        await wineCard(page, 'Offline Malbec').waitFor()
        assert.deepEqual(await segments(page), [`Tried (${OVER})`, `Want to try (${FREE_WISHLIST_LIMIT})`], 'after a refused wishlist wine')

        // A new one, waiting from before: dropped, and said.
        await fillOutbox(page, [NAME_21])
        await page.reload()
        await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor()
        // The list has to be drawn first: before that, the refused wine is missing too and the count is 0.
        await wineCard(page, 'Offline Malbec').waitFor()
        await wineCard(page, NAME_21).waitFor({ state: 'detached' })
        assert.deepEqual([await outbox(page), (await segments(page))[0]], [[], `Tried (${OVER})`], 'a queued new wine')

        // And one typed in now: the upgrade sheet, with nothing stored.
        await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
        await page.getByRole('button', { name: 'Type it in' }).click()
        await later(500)
        if ((await paywall.count()) === 0) {
          await page.getByPlaceholder('e.g. Barolo Riserva').fill(NAME_21)
          await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
          await page.locator('.wine-form-submit').click()
        }
        await paywall.waitFor()
        await page.reload()
        await tab(page, 'Cellar')
        await wineCard(page, 'Offline Malbec').waitFor()
        assert.equal((await segments(page))[0], `Tried (${OVER})`, 'after a refused new wine')
      })
    }))
  } finally {
    delete ACCOUNTS.pastCap
  }
}
