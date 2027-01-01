import assert from 'node:assert/strict'
import { cardFaults, later, openResult, scanCard, scanMenuPhoto, withApp } from '../check-helpers.mjs'

export const name = 'scan: a wine that fails to rank is listed without a score, and an app error after the answer is not blamed on the photo (#936)'

const GOOD = [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }, { name: 'Orchard Bend Malbec', vintage: '2020', price: '$39' }]
/** A year sent as a number makes the matcher throw. */
const ODD = { name: 'Tin Gate Reserve', vintage: 2019, price: '$52' }
const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => ({ size, theme, tabBar: 'ios' })))
const shot = async (page, what, { theme, size }) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/936-${what}-${theme}-${size}.png` })
}

export const check = async () => {
  for (const look of looks) {
    for (const mode of ['menu', 'shelf']) {
      // Not a list of wines: the app fails on the first answer, and reads the next one.
      const answers = [{ wines: { length: 1 }, remaining: 2 }, { wines: [GOOD[0], ODD, GOOD[1]], remaining: 1 }]
      let asked = 0
      const routes = { 'POST /functions/v1/scan-menu': () => ({ status: 200, body: answers[asked++] }) }
      await withApp({ account: 'guest', ...look, routes }, async (page) => {
        const where = `${mode}, ${look.theme} ${look.size}`
        await scanMenuPhoto(page, mode)
        const card = scanCard(page)
        await card.waitFor()
        await later(600)
        assert.match(await card.innerText(), /Couldn't show your wines\s+Your photo was fine\./, where)
        assert.deepEqual(await card.locator('button').allInnerTexts(), ['Try again'], where)
        assert.deepEqual(await cardFaults(card), [], where)
        assert.match(await page.locator('.menu-scan-status').innerText(), /^2 free AI scans left/, `${where}: the scan is counted, as this server can't give it back`)
        await shot(page, `card-${mode}`, look)

        await card.getByRole('button', { name: 'Try again' }).click()
        await page.locator('.menu-result').nth(2).waitFor()
        await later(600)
        const cards = page.locator('.menu-result')
        assert.equal(await cards.count(), 3, where)
        const odd = cards.last()
        assert.match(await odd.innerText(), /2019 Tin Gate Reserve\s+Not enough to match this one/, where)
        await openResult(odd)
        assert.equal(await odd.locator('.menu-score, .predicted-score').count(), 0, `${where}: open or not`)
        assert.equal(await page.locator('.menu-score').count(), 2, `${where}: the others keep their scores`)
        await odd.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await later(300)
        await shot(page, `list-${mode}`, look)
        await odd.getByRole('button', { name: 'Add to cellar' }).click()
        await page.waitForFunction(() => [...document.querySelectorAll('input')].some((input) => input.value === 'Tin Gate Reserve'))
      })
    }
  }
}
