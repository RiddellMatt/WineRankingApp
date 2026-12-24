import assert from 'node:assert/strict'
import { openApp } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'text: 150 gives a 24px root'

export const check = async () => {
  await withApp({ textScale: 150 }, async (page) => {
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '24px')
  })
  for (const textScale of [87, 151, 200]) await assert.rejects(openApp({ textScale }), /from 87.5 to 150 percent/)
}
