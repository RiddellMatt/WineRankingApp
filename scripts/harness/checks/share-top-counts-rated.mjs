import assert from 'node:assert/strict'
import { NOW, USER_ID, wineRow } from '../backend.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = '"Share my top" counts the rated wines it shares, and shows only when there are enough (#969)'

export const check = async () => {
  for (const [rated, unrated, label] of [[2, 6, null], [3, 6, 'Share my top 3'], [12, 3, 'Share my top 10']]) {
    const rows = Array.from({ length: rated + unrated }, (_, n) => ({ ...wineRow(n, 'tried', USER_ID, NOW), ...(n < rated ? { rating: 8, rating_enjoyment: 8 } : { rating: 0, rating_enjoyment: 0 }) }))
    let shared = null
    await withApp({
      account: 'pro',
      routes: {
        'GET /rest/v1/wines': () => ({ status: 200, headers: { 'content-range': `*/${rows.length}` }, body: rows }),
        'POST /rest/v1/top_list_shares': ({ body }) => {
          shared = [body].flat()[0]
          return { status: 201, body: null }
        },
      },
    }, async (page) => {
      await page.locator('.wine-list .wine-card').nth(rows.length - 1).waitFor()
      const share = page.locator('.cellar-share-top button')
      assert.deepEqual(await share.allInnerTexts(), label ? [label] : [], `${rated} rated, ${unrated} not`)
      if (!label) return
      await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: async (what) => { window.sharedList = what } }))
      await share.click()
      await page.waitForFunction(() => window.sharedList)
      const list = shared ? shared.items.length : (await page.evaluate(() => window.sharedList.text)).split('\n').filter((line) => /^\d+\. /.test(line)).length
      assert.equal(`Share my top ${list}`, label)
    })
  }
}
