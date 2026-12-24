import assert from 'node:assert/strict'
import { assertClearOfTabBar, isUnderTabBar } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'tab bar: 83px inset, opaque 83px bar on top of the page, covered controls found'

export const check = async () => {
  await withApp({ tabBar: 'ios' }, async (page) => {
    const seen = await page.evaluate(() => {
      const bar = document.getElementById('harness-tab-bar')
      const box = bar.getBoundingClientRect()
      return {
        inset: getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom').trim(),
        height: box.height, bottom: innerHeight - box.bottom,
        onTop: bar.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 40)),
        dock: getComputedStyle(document.querySelector('.tabs-dock')).display,
        // Opaque: a see-through color would be rgba() or end in "/ alpha)".
        solid: !/rgba|\//.test(getComputedStyle(bar).backgroundColor),
      }
    })
    assert.deepEqual(seen, { inset: '83px', height: 83, bottom: 0, onTop: true, dock: 'none', solid: true })
    await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
    await page.locator('.scan-hub').waitFor()
    await assertClearOfTabBar(page.getByRole('button', { name: 'Type it in' }))
    // A button pinned to the bottom edge of the screen is covered.
    await page.evaluate(() => {
      const low = document.createElement('button')
      low.id = 'harness-check-low'
      low.textContent = 'Low'
      low.style.cssText = 'position:fixed;bottom:0;left:0'
      document.body.append(low)
    })
    assert.equal(await isUnderTabBar(page.locator('#harness-check-low')), true)
    await assert.rejects(assertClearOfTabBar(page.locator('#harness-check-low')), /under the tab bar/)
  })
}
