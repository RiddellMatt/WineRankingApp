import assert from 'node:assert/strict'
import { assertClearOfTabBar, showToast, TAB_BAR_PX } from '../index.mjs'
import { BUSY, expectUnsent, fillOutbox, looks, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'the unsent line fits: both sizes, both themes, large text, a toast up, and the first wine still clear of the tab bar (#524, criterion 12)'

export const check = async () => {
  await Promise.all(looks.map((look) => withApp({ account: 'pro', tabBar: 'ios', ...look, routes: wineWrites(() => BUSY).routes }, async (page) => {
    const name = Object.values(look).join(' ')
    await fillOutbox(page, ['One', 'Two'])
    await page.reload()
    await expectUnsent(page, 2)
    const [card, message, button] = await Promise.all(['.cellar-load-error', '.load-error-message', '.load-error-retry'].map((part) => page.locator(part).boundingBox()))
    assert.ok(message.width >= card.width * 0.5, `${name}: the message is squeezed`)
    assert.ok(message.x + message.width <= button.x + 1 || button.y >= message.y + message.height - 1, `${name}: the button is beside or under the message`)
    assert.ok(button.x >= card.x && button.x + button.width <= card.x + card.width, `${name}: the button is inside`)
    if (look.textScale === 150) assert.ok(button.y >= message.y + message.height - 1, `${name}: wrapped`)
    await assertClearOfTabBar(page.locator('.cellar-load-error'))
    const firstWine = page.locator('.wine-list .wine-name').first()
    if (look.textScale === 100) await assertClearOfTabBar(firstWine)
    else {
      // The first wine's name can be read; the rest of its card may be under the bar.
      const { y, height } = await firstWine.boundingBox()
      const bar = page.viewportSize().height - TAB_BAR_PX
      assert.ok(y + height * 0.75 <= bar, `${name}: the line leaves no wine on screen (name at ${y}, bar at ${bar})`)
      const tapHeight = await page.locator('.load-error-retry').evaluate((element) => element.clientHeight - 2 * parseFloat(getComputedStyle(element, '::after').top))
      assert.ok(tapHeight >= 44, `${name}: Try again is ${tapHeight}px to tap`)
    }
    await showToast(page)
    const toast = await page.locator('.toast').boundingBox()
    assert.ok(toast.y >= card.y + card.height || toast.y + toast.height <= card.y, `${name}: the toast covers it`)
    if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/unsent-${name.replaceAll(' ', '-')}.png` })
  })))
}
