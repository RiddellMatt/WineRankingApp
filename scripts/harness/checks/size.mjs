import assert from 'node:assert/strict'
import { withApp } from '../check-helpers.mjs'

export const name = 'size: 375x667 and 430x932'

export const check = async () => {
  for (const size of ['375x667', '430x932']) {
    await withApp({ size }, async (page) => assert.equal(await page.evaluate(() => `${innerWidth}x${innerHeight}`), size))
  }
}
