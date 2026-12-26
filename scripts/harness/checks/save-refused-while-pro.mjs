import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../../src/config.ts'
import { assertNeverFree, isPro, later, looks, missedMember, outbox, refusedUpdate, savedCopy, segments, tab, typeWine, watchForFree } from '../check-helpers.mjs'

export const name = 'plan: a wine the server refuses while the screen says Pro stays on the form, with no points and no upgrade sheet (#525)'

export const check = async () => {
  const sizes = looks.filter(({ textScale }) => textScale === 100)
  const keptOnPhone = async (page) => JSON.parse(await savedCopy(page)).filter((wine) => wine.status === 'tried').length
  await Promise.all(sizes.map(async (look) => {
    const wines = { full: true }
    const refuse = (request) => (!wines.full ? undefined : request.method === 'POST' ? { status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } } : refusedUpdate(request))
    await missedMember({ ...look, extraRoutes: { '/rest/v1/wines': refuse } }, async (page, store) => {
      await watchForFree(page)
      await page.reload()
      await store.asked(1)
      store.answer(1, 'unconfirmed')
      await later(1500)
      await isPro(page)
      await page.evaluate(() => {
        window.claims = []
        new MutationObserver(() => {
          for (const claim of document.querySelectorAll('.xp-toast, .pro-paywall, .rank-reveal-panel')) window.claims.push(claim.className)
        }).observe(document, { childList: true, subtree: true })
      })
      const form = page.locator('.wine-form-modal')
      const notSaved = form.getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true })
      const refused = async (where) => {
        await page.locator('.wine-form-submit').click()
        await notSaved.waitFor({ timeout: 5000 })
        await later(1000)
        assert.deepEqual(await page.evaluate(() => window.claims), [], `${where}: points, a rank or the upgrade sheet`)
        await assertNeverFree(page)
      }
      await typeWine(page, 'Twenty First')
      await refused('a typed wine')
      assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Twenty First')
      assert.equal(await keptOnPhone(page), FREE_WINE_LIMIT, 'the cellar is as it was')
      assert.equal(await outbox(page).then((waiting) => waiting.length), 0)
      // The server catches up, and the same form saves it: points and all.
      wines.full = false
      await page.locator('.wine-form-submit').click()
      await form.waitFor({ state: 'detached' })
      await page.waitForFunction(() => window.claims.some((claim) => claim.includes('xp-toast') || claim.includes('rank-reveal')))
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await tab(page, 'Cellar')
      assert.equal((await segments(page))[0], `Tried (${FREE_WINE_LIMIT + 1})`)
      // Want to try, then Mark as tried.
      wines.full = true
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.getByRole('button', { name: /Mark as tried/ }).first().click()
      await form.waitFor()
      await later(3000)
      await page.evaluate(() => (window.claims = []))
      await refused('mark as tried')
      assert.equal(await keptOnPhone(page), FREE_WINE_LIMIT + 1, 'still on the wishlist')
      // Cancel, and it is where it was.
      await form.locator('.modal-header').getByRole('button').first().click()
      await form.waitFor({ state: 'detached' })
      assert.deepEqual(await segments(page), [`Tried (${FREE_WINE_LIMIT + 1})`, `Want to try (${FREE_WISHLIST_LIMIT})`])
    })
  }))
}
