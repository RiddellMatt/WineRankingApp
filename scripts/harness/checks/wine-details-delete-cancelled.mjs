import assert from 'node:assert/strict'
import { looks, recordData, withApp } from '../check-helpers.mjs'

export const name = 'a wine\'s details: Delete, then Cancel, a tap outside or Escape, goes back to the wine where it was, with Delete in focus; Remove takes the wine and its details away (#1083)'

export const check = async () => {
  await Promise.all(looks.flatMap((look) => ['reduce', 'no-preference'].map(async (reducedMotion) => {
    const where = `${Object.values(look).join(' ')}, motion ${reducedMotion}`
    await withApp({ ...look, account: 'pro', tabBar: 'ios' }, async (page) => {
      await page.emulateMedia({ reducedMotion })
      const sent = recordData(page)
      const removals = () => sent.filter(({ what }) => /^DELETE .*\/wines$/.test(what)).length
      const sheet = page.locator('.wine-detail-sheet')
      const question = page.getByRole('alertdialog')
      const remove = sheet.getByRole('button', { name: /^Delete / })
      const scrolled = () => sheet.locator('.wine-detail-body').evaluate((body) => body.scrollTop)
      const shot = async (what) => {
        if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/delete-${what}-${where.replaceAll(/[ ,]+/g, '-')}.png` })
      }
      const wines = page.locator('.wine-list .wine-card')
      const before = await wines.count()
      const title = await wines.first().locator('.wine-name').innerText()
      await wines.first().locator('.wine-main').click()
      await sheet.waitFor()

      for (const [way, cancel] of [
        ['Cancel', () => question.getByRole('button', { name: 'Cancel' }).click()],
        ['outside', () => page.mouse.click(20, 20)],
        ['Escape', () => page.keyboard.press('Escape')],
      ]) {
        await remove.click()
        await question.waitFor()
        const at = await scrolled()
        // On the big phone this wine may fit whole.
        if (look.size === '375x667') assert.ok(at > 0, `${where}: nothing scrolled, so this proves nothing`)
        assert.match(await question.innerText(), /^Remove/, where)
        // Past the fade and the question's own rise, so each is looked at whole.
        await page.waitForTimeout(400)
        await shot('question')
        assert.equal(await sheet.count(), 1, `${where}, ${way}: the wine went when the question came`)
        await cancel()
        await question.waitFor({ state: 'detached' })
        // Longer than a sheet takes to leave: one on its way out is still there at first.
        await page.waitForTimeout(400)
        assert.equal(await sheet.count(), 1, `${where}, ${way}: back on the cellar`)
        assert.equal(await scrolled(), at, `${where}, ${way}: the details moved`)
        assert.ok(await remove.evaluate((button) => document.activeElement === button), `${where}, ${way}: Delete isn't in focus`)
        await shot('cancelled')
      }
      assert.equal(await wines.count(), before, where)
      assert.equal(removals(), 0, `${where}: removed without a yes`)

      // Escape is the sheet's again.
      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'detached' })

      await wines.first().locator('.wine-main').click()
      await remove.click()
      await question.getByRole('button', { name: 'Remove' }).click()
      await sheet.waitFor({ state: 'detached' })
      await question.waitFor({ state: 'detached' })
      assert.equal(await wines.count(), before - 1, where)
      assert.notEqual(await wines.first().locator('.wine-name').innerText(), title, where)
      for (let i = 0; i < 50 && removals() === 0; i++) await page.waitForTimeout(100)
      assert.equal(removals(), 1, where)
      await wines.first().locator('.wine-main').click()
      await sheet.waitFor()
    })
  })))
}
