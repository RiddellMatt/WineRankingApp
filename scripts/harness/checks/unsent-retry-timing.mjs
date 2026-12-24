import assert from 'node:assert/strict'
import { BUSY, expectUnsent, fillOutbox, hide, later, saveWine, tap, typeWine, unsentGone, unsentLine, unsentWords, watchUnsent, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'unsent changes are tried again after 5 and 15 seconds, at once on Try again, a reconnect and a return, and never while hidden or offline (#524, criteria 5, 6, 8 and 9)'

export const check = async () => {
  const gaps = (tries) => tries.slice(1).map(({ at }, n) => Math.round((at - tries[n].at) / 1000))
  await Promise.all([
    // The schedule, from a direct save.
    (async () => {
      let refuse = true
      const writes = wineWrites(() => (refuse ? BUSY : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await typeWine(page, 'Dinner Barolo')
        await saveWine(page)
        await expectUnsent(page, 1)
        await later(22_000)
        assert.deepEqual(gaps(writes.tries), [5, 15])
        // Try again starts it over.
        refuse = false
        const toasts = await page.locator('.toast').count()
        await tap(page, 'Try again')
        await unsentGone(page, 3000)
        assert.equal(await page.locator('.toast').count(), toasts, 'no new toast')
        await later(7000)
        assert.deepEqual([writes.arrived, writes.tries.length], [['Dinner Barolo'], 4], 'once in the account, and nothing after')
      })
    })(),
    // Hidden and offline.
    (async () => {
      const writes = wineWrites(() => BUSY)
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['Dinner Barolo'])
        await page.reload()
        await expectUnsent(page, 1)
        // The launch sends before the cellar loads and once more after.
        await later(1500)
        await hide(page, true)
        const before = writes.tries.length
        await later(8000)
        assert.equal(writes.tries.length, before, 'hidden')
        await hide(page, false)
        await later(1000)
        assert.equal(writes.tries.length, before + 1, 'back: at once')
        await later(5500)
        assert.equal(writes.tries.length, before + 2, 'and after 5 seconds')
        await page.context().setOffline(true)
        await unsentGone(page, 2000)
        await later(17_000)
        assert.equal(writes.tries.length, before + 2, 'offline')
        await page.context().setOffline(false)
        await later(2500)
        assert.equal(writes.tries.length, before + 3, 'reconnected: at once')
        await expectUnsent(page, 1)
      })
    })(),
    // Try again: busy while it runs, joined and not doubled, and the line stays when it fails.
    (async () => {
      let answer = () => BUSY
      const writes = wineWrites(() => answer())
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await watchUnsent(page)
        await fillOutbox(page, ['Dinner Barolo'])
        await page.reload()
        await expectUnsent(page, 1)
        answer = () => later(7000).then(() => BUSY)
        const before = writes.tries.length
        await tap(page, 'Try again')
        const button = unsentLine(page).getByRole('button')
        assert.deepEqual([await button.innerText(), await button.isDisabled()], ['Trying…', true])
        await hide(page, false)
        await later(6000)
        assert.equal(writes.tries.length, before + 1, 'joined')
        await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 4000 })
        await expectUnsent(page, 1)
        assert.equal(await page.locator('.toast').count(), 0)
        answer = () => BUSY
        // Refused at once, the tap still shows that it did something.
        await later(6000)
        const shown = await page.evaluate(() => new Promise((resolve) => {
          const button = document.querySelector('.cellar-load-error .load-error-retry')
          button.click()
          let from = null
          const look = () => {
            const trying = button.textContent === 'Trying…' && button.disabled
            if (trying && from === null) from = performance.now()
            if (!trying && from !== null) return resolve(performance.now() - from)
            requestAnimationFrame(look)
          }
          requestAnimationFrame(look)
        }))
        assert.ok(shown >= 500 && shown < 1500, `"Trying…" showed for ${Math.round(shown)}ms`)
        await expectUnsent(page, 1)
        assert.deepEqual(await page.evaluate(() => window.saidUnsent), [unsentWords(1)], 'said once, whatever is tried')
      })
    })(),
  ])
}
