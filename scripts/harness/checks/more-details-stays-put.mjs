import assert from 'node:assert/strict'
import { later, typeWine, withApp } from '../check-helpers.mjs'

export const name = '“More details” opens under the finger, with nothing above it opening too, and closed it says the place and price already filled in (#1016)'

export const check = async () => {
  for (const size of ['375x667', '430x932']) {
    await withApp({ account: 'pro', size, tabBar: 'ios' }, async (page) => {
      await typeWine(page, 'Plain Creek')
      // As on an iPhone, which doesn't hold the scroll when something above grows.
      await page.addStyleTag({ content: '* { overflow-anchor: none !important }' })
      const line = page.locator('.form-details-toggle')
      await line.scrollIntoViewIfNeeded()
      const top = () => line.evaluate((el) => Math.round(el.getBoundingClientRect().top))
      const before = await top()
      await line.click()
      await later(400)
      assert.equal(await top(), before, `${size}: it stays where it was tapped`)
      assert.deepEqual(await page.locator('.form-adds button').allInnerTexts().then((all) => all.map((words) => words.trim())), ['Write a note', 'Add a photo'], `${size}: the note and the photo are still a tap away`)

      await page.locator('.form-row-head').filter({ hasText: 'Price and value' }).click()
      await page.getByLabel('Glass price in dollars').fill('14')
      await page.locator('.form-row-head').filter({ hasText: 'Where you drank it' }).click()
      await page.locator('.form-row').filter({ hasText: 'Where you drank it' }).locator('input').fill('Corner Bar')
      await page.locator('.form-row').filter({ hasText: 'Where you drank it' }).getByText(/^(Use|Add) .*Corner Bar/).first().click({ timeout: 4000 })
      await line.click()
      assert.match(await line.innerText(), /Corner Bar/, `${size}: the place shows on the closed line`)
      assert.match(await line.innerText(), /\$14 glass/, `${size}: and the price`)
    })
  }
}
