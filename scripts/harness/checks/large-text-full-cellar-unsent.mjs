import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../../src/config.ts'
import { ACCOUNTS, USER_ID } from '../backend.mjs'
import { TAB_BAR_PX } from '../index.mjs'
import { BUSY, expectUnsent, shortTaps, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'large text, a full free cellar and unsent changes: the first line of the first wine still shows, and everything above it stays readable and 44px to tap (#542)'

export const check = async () => {
  const shown = ['red', 'white'].flatMap((theme) => [125, 135, 150].flatMap((textScale) => [1, 12].map((count) => ({ theme, textScale, count }))))
  const wrong = []
  // Four at a time: each opens its own page.
  const open = async () => {
    for (let look; (look = shown.shift()); ) {
      const { count, ...rest } = look
      await withApp({ account: 'free', tabBar: 'ios', size: '375x667', ...rest, routes: wineWrites(() => BUSY).routes }, async (page) => {
        // Edits to wines already in the cellar, so it stays exactly full.
        await page.evaluate(([key, cache, count]) => {
          const tried = JSON.parse(localStorage.getItem(cache)).filter((wine) => wine.status !== 'wishlist')
          localStorage.setItem(key, JSON.stringify(tried.slice(-count).map((wine, n) => ({ op: 'upsert', wine, queuedAt: n + 1 }))))
        }, [`decanti.cellar-outbox.v1.${USER_ID}`, `decanti.cellar-cache.v1.${USER_ID}`, count])
        await page.reload()
        await expectUnsent(page, count)
        for (const [segment, list, sentence] of [
          ['Tried', '.wine-list', `You've used all ${FREE_WINE_LIMIT} free wines.`],
          ['Want to try', '.wishlist-list', `You've used all ${FREE_WISHLIST_LIMIT} free wishlist spots.`],
        ]) {
          const name = `${Object.values(rest).join(' ')}, ${count} unsent, ${segment}`
          await page.locator('.cellar-segment-btn').filter({ hasText: segment }).click()
          await page.locator(`${list} .wine-name`).first().waitFor()
          assert.equal(await page.locator('.limit-banner > span').innerText(), sentence, name)
          const seen = await page.evaluate((list) => {
            const wine = document.querySelector(`${list} .wine-name`)
            const words = document.createRange()
            words.selectNodeContents(wine)
            const line = [...words.getClientRects()].find((box) => box.width > 0)
            const rows = ['.cellar-load-error', '.cellar-segment', '.cellar-summary', '.limit-banner', '.cellar-search-row', '.cellar-chip', '.wine-card, .wishlist-card']
              .map((part) => [part, document.querySelector(part)?.getBoundingClientRect()]).filter(([, box]) => box)
            return {
              // Its letters and the whole line they sit on.
              bottom: Math.max(line.bottom, wine.getBoundingClientRect().top + parseFloat(getComputedStyle(wine).lineHeight)),
              overlap: rows.slice(1).filter(([, box], n) => box.top < rows[n][1].bottom).map(([part]) => `${part} overlaps the row above it`),
              spilled: [...document.querySelectorAll('.limit-banner > *, .cellar-segment-btn, .load-error > *')].filter((element) => {
                const [inner, outer] = [element.getBoundingClientRect(), element.parentElement.getBoundingClientRect()]
                const text = document.createRange()
                text.selectNodeContents(element)
                const words = text.getBoundingClientRect()
                return inner.top < outer.top || inner.bottom > outer.bottom || words.left < inner.left - 0.5 || words.right > inner.right + 0.5 || words.top < outer.top || words.bottom > outer.bottom
              }).map((element) => `"${element.textContent}" spills out`),
            }
          }, list)
          const bar = page.viewportSize().height - TAB_BAR_PX
          if (seen.bottom > bar) wrong.push(`${name}: no wine shows (the first line of its name ends at ${Math.round(seen.bottom)}px, the tab bar starts at ${bar}px)`)
          wrong.push(...[...(await shortTaps(page)), ...seen.overlap, ...seen.spilled].map((what) => `${name}: ${what}`))
          if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/full-${name.replace(/[ ,]+/g, '-')}.png` })
        }
        await page.locator('.cellar-segment-btn').filter({ hasText: 'Tried' }).click()
        await page.locator('.limit-banner').getByRole('button', { name: 'Upgrade' }).click()
        await page.locator('.pro-paywall').filter({ hasText: 'Your cellar is full' }).waitFor()
      })
    }
  }
  await Promise.all(Array.from({ length: 4 }, open))
  // With no banner in between, the summary sits right on the search box: Pro, and a
  // free account with room, whose counter is in the summary (19 of 20).
  ACCOUNTS.nearlyFull = { tried: FREE_WINE_LIMIT - 1, wishlist: 2, pro: false, scansUsed: 0 }
  try {
    for (const [account, textScale] of [['pro', 115], ['pro', 125], ['pro', 135], ['pro', 150], ['nearlyFull', 110], ['nearlyFull', 120], ['nearlyFull', 130], ['nearlyFull', 140], ['nearlyFull', 148], ['nearlyFull', 150]]) {
      await withApp({ account, tabBar: 'ios', size: '375x667', textScale }, async (page) => {
        wrong.push(...(await shortTaps(page)).map((what) => `${account} ${textScale}: ${what}`))
      })
    }
  } finally {
    delete ACCOUNTS.nearlyFull
  }
  assert.equal(wrong.length, 0, wrong.join('\n'))
}
