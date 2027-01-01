import assert from 'node:assert/strict'
import { NOW, USER_ID, withRows, wineRow } from '../backend.mjs'
import { looks, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'a wine\'s details: the label photo stands right of the score, and with none the facts do; "Write a note" and "Add a photo" open the form at that part, and Edit at its top; nothing behind the sheet scrolls (#1015, #1044)'

const PHOTO = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40"><rect width="30" height="40" fill="#456"/></svg>').toString('base64')}`
const wine = (n, name, more) => ({ ...wineRow(n, 'tried', USER_ID, NOW), name, notes: '', rating: 7.75, rating_enjoyment: 7.75, rating_value: 7.75, rating_buy_again: 10, ...more })
const rows = [
  wine(0, 'With Photos', { photo_urls: [PHOTO, `${PHOTO}#2`, `${PHOTO}#3`], notes: 'Rose and tar.' }),
  wine(1, 'No Photo', {}),
  wine(2, 'Never Scored', { rating: 0, rating_enjoyment: 0, rating_value: null, rating_buy_again: null }),
  wine(3, 'Photo No Note', { photo_urls: [PHOTO] }),
  // Enough for the cellar to offer its order and filter sheet.
  ...Array.from({ length: 12 }, (_, n) => wine(n + 4, `Other ${n}`, { rating: 5 })),
]

export const check = async () => {
  await Promise.all(looks.filter(({ theme }) => theme === 'white').map(async (look) => {
    const where = Object.values(look).join(' ')
    await withApp({ ...look, account: 'pro', tabBar: 'ios', routes: { 'GET /rest/v1/wines': () => withRows({ status: 200 }, rows) } }, async (page) => {
      const sheet = page.locator('.wine-detail-sheet')
      const form = page.locator('.wine-form-modal')
      const open = async (name) => {
        await wineCard(page, name).locator('.wine-main').click()
        await sheet.waitFor()
      }
      const close = async () => {
        await page.keyboard.press('Escape')
        await sheet.waitFor({ state: 'detached' })
      }
      const box = (part) => sheet.locator(part).first().boundingBox()

      await open('With Photos')
      const [score, photo, whole] = [await box('.wine-verdict-score'), await box('.is-lead .wine-photo-thumb'), await box('.wine-detail-summary')]
      assert.ok(photo.x >= score.x + score.width && photo.x + photo.width >= whole.x + whole.width - 1, `${where}: the photo isn't at the right of the score`)
      assert.equal(await sheet.locator('.is-rest .wine-photo-thumb').count(), 2, where)
      await sheet.getByRole('button', { name: 'Open photo 3', exact: true }).click()
      assert.equal(await page.getByRole('dialog', { name: 'Photo 3 of 3' }).count(), 1, where)
      await page.locator('.wine-photo-lightbox-close').click()
      assert.equal(await sheet.locator('.wine-detail-invite').count(), 0, `${where}: asks for a note it has`)
      await close()

      await open('No Photo')
      const [alone, facts] = [await box('.wine-verdict-score'), await box('.wine-verdict-facts')]
      // At large text there is no room beside it, and the facts go under.
      if (look.textScale === 100) assert.ok(facts.x >= alone.x + alone.width && facts.y < alone.y + alone.height, `${where}: a hole beside the score`)
      await sheet.getByRole('button', { name: 'Write a note' }).click()
      await form.locator('.note-field').waitFor()
      await page.waitForFunction(() => document.activeElement?.closest('.note-field'), null, { timeout: 4000 })
      await form.getByRole('button', { name: 'Close' }).click()
      await form.waitFor({ state: 'detached' })

      await open('No Photo')
      await sheet.getByRole('button', { name: 'Add a photo' }).click()
      await form.getByText('Choose photos').waitFor()
      assert.equal(await form.locator('.note-field').count(), 0, `${where}: opened at the note`)
      await form.getByRole('button', { name: 'Close' }).click()
      await form.waitFor({ state: 'detached' })

      // The part asked for is for that opening only.
      await open('No Photo')
      await sheet.locator('.wine-detail-edit').click()
      await form.waitFor()
      await page.waitForTimeout(600)
      assert.equal(await form.locator('.note-field, .wine-photo-field').count(), 0, `${where}: Edit opened at a part`)
      assert.equal(await form.locator('.wine-form-body').evaluate((body) => body.scrollTop), 0, where)
      await form.getByRole('button', { name: 'Close' }).click()
      await form.waitFor({ state: 'detached' })

      await open('Photo No Note')
      assert.deepEqual(await sheet.locator('.wine-detail-invite button').allInnerTexts(), ['Write a note'], where)
      await close()

      // One red button: "Rate it" on a wine never scored.
      await open('Never Scored')
      assert.deepEqual(await sheet.locator('.btn.primary').allInnerTexts(), ['Rate it'], where)
      assert.equal(await sheet.locator('.wine-detail-invite').count(), 0, where)

      // Pulled down and held, with a scroll over it: the layer behind stays put (#1044).
      const grabber = await sheet.locator('.sheet-grabber').boundingBox()
      await page.mouse.move(grabber.x + grabber.width / 2, grabber.y + 2)
      await page.mouse.down()
      await page.mouse.move(grabber.x + grabber.width / 2, grabber.y + 100, { steps: 5 })
      const pulled = await sheet.boundingBox()
      await page.mouse.wheel(0, 400)
      await page.waitForTimeout(400)
      assert.equal(await page.locator('.wine-detail-backdrop').evaluate((layer) => layer.scrollTop), 0, `${where}: the layer behind the sheet scrolled`)
      assert.ok(pulled.y > grabber.y + 50 && Math.abs((await sheet.boundingBox()).y - pulled.y) < 1, `${where}: the sheet moved`)
      await page.mouse.up()

      // The other sheets that are pulled down to close: nothing behind them scrolls either.
      const scrollsBehind = (backdrop) => page.locator(backdrop).evaluate((layer) => {
        layer.firstElementChild.style.cssText = 'animation: none; transform: translateY(300px)'
        return getComputedStyle(layer).overflowY !== 'hidden' && layer.scrollHeight > layer.clientHeight
      })
      await sheet.waitFor({ state: 'detached', timeout: 1000 }).catch(() => page.keyboard.press('Escape'))
      await page.locator('.cellar-order-btn').click()
      assert.equal(await scrollsBehind('.cellar-view-backdrop'), false, `${where}: behind Order and filter`)
    })
  }))
}
