import assert from 'node:assert/strict'
import { withApp } from '../check-helpers.mjs'

export const name = 'After a label scan the form stays at the top, on the photo and the wine with the score under it, and an unclear one asks only about what it wasn’t sure of (#951, #1016)'

const answer = (uncertain) => ({ status: 200, body: { label: { name: 'Catena Zapata Malbec Argentino', winery: 'Catena Zapata', vintage: 2019, varietal: 'Malbec', region: 'Mendoza, Argentina', type: 'Red', uncertain }, remaining: 28 } })

export const check = async () => {
  for (const size of ['375x667', '430x932']) {
    for (const [uncertain, asked] of [[[], []], [['vintage', 'region'], ['Vintage', 'Region']], [['name'], []]]) {
      const where = `${size}, unsure of ${uncertain.join(' and ') || 'nothing'}`
      await withApp({ account: 'pro', size, tabBar: 'ios', routes: { 'POST /functions/v1/scan-label': () => answer(uncertain) } }, async (page) => {
        await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Scan label' }).click()])
        await chooser.setFiles({ name: 'label.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 260 } }) })
        const form = page.locator('.wine-form-modal')
        await form.locator('.read-wine h3').waitFor()
        // Longer than the scroll to the rating used to wait and take.
        await page.waitForTimeout(900)
        assert.equal(await form.locator('.wine-form-body').evaluate((box) => box.scrollTop), 0, `${where}: at the top`)
        const inView = (part) => form.locator(part).first().evaluate((el) => {
          const [box, shown] = [el.getBoundingClientRect(), document.querySelector('.wine-form-body').getBoundingClientRect()]
          return box.height > 0 && box.top >= shown.top - 1 && box.bottom <= shown.bottom + 1
        })
        for (const part of ['.read-wine-photo', '.read-wine h3', '.scan-summary', '.type-chip[aria-checked=true]', '.score-slider.is-main']) {
          assert.ok(await inView(part), `${where}: ${part} shows without a scroll`)
        }
        const order = await form.evaluate((el) => el.querySelector('.read-wine').compareDocumentPosition(el.querySelector('.score-slider')) & Node.DOCUMENT_POSITION_FOLLOWING)
        assert.ok(order, `${where}: the score is under the wine`)
        assert.deepEqual((await form.locator('.label-fields .field > span').allInnerTexts()).map((words) => words.replace(/\s*Check$/, '')), asked, `${where}: the fields asked about`)
        assert.equal(await form.locator('.name-field').isVisible(), uncertain.includes('name'), `${where}: the name`)
        if (uncertain.includes('name')) {
          assert.match(await form.locator('.name-field > label').innerText(), /^Wine name\s*Check$/, `${where}: the name box says what it is`)
          assert.equal(await form.getByRole('textbox', { name: /^Wine name/ }).count(), 1, `${where}: and is called that`)
        }
        assert.equal(await form.locator('.wine-form-score').count(), 0, `${where}: the score shows, so no button to it`)
        assert.equal(await form.locator('.same-night').count(), 0, `${where}: no comparison before a score`)
        assert.equal(await form.locator('.score-track .score-likely-mark').count(), 1, `${where}: the likely score is marked on the slider`)

        if (!uncertain.length) {
          await form.locator('.score-slider.is-main').getByRole('slider').press('End')
          await form.locator('.same-night').waitFor()
        } else {
          await page.getByRole('button', { name: 'Looks right' }).click()
          assert.equal(await form.locator('.unsure').count(), 0, `${where}: accepted`)
          // Saved without a score, and never as 0 out of 10.
          const [saved] = await Promise.all([
            page.waitForRequest((request) => request.method() === 'POST' && new URL(request.url()).pathname === '/rest/v1/wines'),
            form.locator('.wine-form-submit').click(),
          ])
          const [row] = [saved.postDataJSON()].flat()
          assert.deepEqual([row.name, row.vintage, row.region], ['Catena Zapata Malbec Argentino', 2019, 'Mendoza, Argentina'])
          await form.waitFor({ state: 'detached' })
          assert.equal(await page.getByText('0/10', { exact: true }).count(), 0)
        }
      })
    }
  }

  // Large text on a small phone: the wine fills the form, and a button by the save leads to the score.
  for (const uncertain of [[], ['vintage', 'region']]) {
    await withApp({ account: 'pro', size: '375x667', textScale: 150, tabBar: 'ios', routes: { 'POST /functions/v1/scan-label': () => answer(uncertain) } }, async (page) => {
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Scan label' }).click()])
      await chooser.setFiles({ name: 'label.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 260 } }) })
      const form = page.locator('.wine-form-modal')
      await form.locator('.read-wine h3').waitFor()
      await page.waitForTimeout(900)
      assert.equal(await form.locator('.wine-form-body').evaluate((box) => box.scrollTop), 0, 'at the top, on the wine')
      const ways = await form.locator('.modal-actions-buttons .btn').evaluateAll((buttons) => buttons.map((button) => {
        const { left, right, height } = button.getBoundingClientRect()
        return [button.innerText, left >= 0 && right <= innerWidth && height >= 44 && button.scrollWidth <= button.clientWidth]
      }))
      assert.deepEqual(ways, [['Score it', true], ['Add to cellar', true]])
      await form.getByRole('button', { name: 'Score it' }).click()
      const shown = await form.locator('.score-slider.is-main').evaluate((el) => {
        const [box, body] = [el.getBoundingClientRect(), document.querySelector('.wine-form-body').getBoundingClientRect()]
        return box.top >= body.top - 1 && box.bottom <= body.bottom + 1
      })
      assert.ok(shown, 'the score and its slider show')
      await page.keyboard.press('End')
      assert.equal(await form.getByRole('button', { name: 'Score it' }).count(), 0, 'scored: the button goes')
    })
  }
}
