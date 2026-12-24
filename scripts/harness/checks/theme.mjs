import assert from 'node:assert/strict'
import { assertTheme, openApp } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'theme: red is classic, white is light, a mismatch throws'

export const check = async () => {
  for (const [theme, id, other] of [['red', 'classic', 'white'], ['white', 'light', 'red']]) {
    await withApp({ theme }, async (page) => {
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), id)
      await assert.rejects(assertTheme(page, other), /data-theme/)
    })
  }
  await assert.rejects(openApp({ theme: 'classic' }), /theme must be one of/)
}
