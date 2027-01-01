import assert from 'node:assert/strict'
import { BUSY, DOWN, deleteWine, expectUnsent, fillOutbox, later, outbox, saveWine, tap, typeWine, unsentGone, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'one refused change holds nothing back, a save that works sends the rest, and the last one leaves without a jump (#524, criteria 7, 9 and 10)'

export const check = async () => {
  await Promise.all([
    (async () => {
      const writes = wineWrites((what) => (what === 'Stuck' ? DOWN : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['One', 'Stuck', 'Two'])
        await page.reload()
        await expectUnsent(page, 1)
        assert.deepEqual([writes.arrived, await outbox(page)], [['One', 'Two'], ['upsert Stuck']])
      })
    })(),
    ...['save', 'removal'].map(async (way) => {
      let refuse = true
      const writes = wineWrites(() => (refuse ? BUSY : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['One', 'Two'])
        await page.reload()
        await expectUnsent(page, 2)
        // Past the first retry, so the next is 15 seconds away.
        await later(5500)
        refuse = false
        if (way === 'save') {
          await typeWine(page, 'Three')
          await saveWine(page)
        } else await deleteWine(page, 'Whispering Angel')
        await unsentGone(page, 4000)
        assert.deepEqual(writes.arrived.sort(), ['One', 'Two', way === 'save' ? 'Three' : 'removal'].sort(), way)
        await page.reload()
        for (const name of ['One', 'Two']) await page.locator('.wine-name').filter({ hasText: new RegExp(`^${name}\\b`) }).waitFor()
      })
    }),
    // Scrolled down when it goes.
    (async () => {
      let refuse = true
      const writes = wineWrites(() => (refuse ? BUSY : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['One'])
        await page.reload()
        await expectUnsent(page, 1)
        const card = page.locator('.wine-list .wine-name').nth(8)
        await card.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await later(300)
        const before = (await card.boundingBox()).y
        refuse = false
        await unsentGone(page)
        await later(300)
        assert.ok(Math.abs((await card.boundingBox()).y - before) <= 1, 'the wine being read stays put')
        assert.equal(await page.locator('.toast').count(), 0)
      })
    })(),
    // Changed again while an older change to it is waiting or on its way: the newest is what the account ends up with.
    ...['waiting', 'on its way'].map(async (when) => {
      let answer = () => BUSY
      const bodies = []
      const routes = { 'POST /rest/v1/wines': async ({ body }) => {
        const refused = await answer()
        if (refused === undefined) bodies.push([body].flat()[0].rating_buy_again)
        return refused
      } }
      await withApp({ account: 'pro', routes }, async (page) => {
        await fillOutbox(page, ['One'])
        await page.reload()
        await expectUnsent(page, 1)
        const heart = page.getByRole('button', { name: /^(Unf|F)avorite One 2016$/ })
        const wasFavorite = (await heart.getAttribute('aria-pressed')) === 'true'
        // The launch's second send is over.
        await later(1500)
        answer = () => later(1500).then(() => undefined)
        if (when === 'on its way') await tap(page, 'Try again')
        await heart.click()
        await unsentGone(page)
        await later(2500)
        assert.deepEqual(await outbox(page), [], when)
        assert.equal(bodies.length, when === 'waiting' ? 1 : 2, `${when}: ${JSON.stringify(bodies)} was ${wasFavorite}`)
        await page.reload()
        assert.equal((await heart.getAttribute('aria-pressed')) === 'true', !wasFavorite, `${when}: the older change landed last`)
      })
    }),
    // Refused for good: today's words, and out of the count.
    (async () => {
      let final = false
      const writes = wineWrites((what) => (final && what === 'One' ? { status: 400, body: { code: '23514', message: 'violates check constraint' } } : what === 'One' ? BUSY : DOWN))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await fillOutbox(page, ['One', 'Two'])
        await page.reload()
        await expectUnsent(page, 2)
        final = true
        await tap(page, 'Try again')
        await page.locator('.toast').filter({ hasText: "Some changes saved on this phone couldn't be saved to your account." }).waitFor()
        await expectUnsent(page, 1)
      })
    })(),
  ])
}
