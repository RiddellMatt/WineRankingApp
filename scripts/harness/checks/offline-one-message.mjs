import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { later, looks, reopenLater, tab, withApp } from '../check-helpers.mjs'

export const name = 'one message offline: the line or the pill, never both, the message keeps its width at any text size, the first wine shows at normal size, and the pill never says a change is lost (#452, fix round 1)'

export const check = async () => {
  await Promise.all(looks.flatMap((look) => ['guest', 'free'].map((account) => withApp({ account, tabBar: 'ios', ...look }, async (page) => {
    const name = `${account} ${Object.values(look).join(' ')}`
    const pill = page.locator('.offline-banner')
    const one = async (where) => {
      await later(400)
      const said = (await pill.count()) + (await page.locator('.cellar-load-error, .needs-connection').count())
      assert.equal(said, 1, `${name}, ${where}`)
    }
    await reopenLater(page)
    await one('cellar')
    const card = await page.locator('.cellar-load-error').boundingBox()
    const message = await page.locator('.load-error-message').boundingBox()
    assert.ok(message.width >= card.width * 0.5, `${name}: the message is squeezed to ${Math.round(message.width)} of ${Math.round(card.width)}px`)
    if (look.textScale === 100) await assertClearOfTabBar(page.locator('.wine-list .wine-name').first())
    await page.locator('.wine-name').first().click()
    await page.locator('.wine-detail-sheet').waitFor()
    await pill.waitFor()
    assert.match(await pill.innerText(), /^You're offline\. Some things won't load until you reconnect\.$/)
    await page.keyboard.press('Escape')
    await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
    await pill.waitFor({ state: 'detached' })
    await tab(page, 'More')
    await one('More')
    await tab(page, 'Cellar')
    await one('back')
    await page.context().setOffline(false)
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
    assert.equal(await pill.count(), 0)
  }))))
}
