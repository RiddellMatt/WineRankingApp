import assert from 'node:assert/strict'
import { typeWine, withApp } from '../check-helpers.mjs'

export const name = 'A value the form can’t save is shown and said, also from a closed line or closed “More details”, and nothing is sent until it is put right (#1016)'

const row = (page, title) => page.locator('.form-row-head').filter({ hasText: title })
const details = (page) => page.locator('.form-details-toggle')
const save = (page) => page.locator('.wine-form-submit').click()

/** All of it inside the part of the form that shows. */
const inView = (field) => field.evaluate((el) => {
  const [box, shown] = [el.getBoundingClientRect(), document.querySelector('.wine-form-body').getBoundingClientRect()]
  return box.height > 0 && box.top >= shown.top - 1 && box.bottom <= shown.bottom + 1
})

const CASES = [
  ['a price', 'Price and value', 'Bottle price in dollars', '12.555', /two decimals/, '12.50'],
  ['a date to come', 'Had it again', 'Date for time 2', '2099-01-01', /hasn't come yet/, '2026-01-02'],
  ['a vintage', null, 'Vintage', '3000', /1900 to 2100/, '2019'],
]

export const check = async () => {
  for (const look of [{ size: '375x667' }, { size: '375x667', textScale: 150 }, { size: '430x932' }]) {
    for (const [what, line, label, bad, words, good] of CASES) {
      for (const hide of line ? ['the line', 'the line and More details', 'More details'] : ['More details']) {
        const where = `${Object.values(look).join(' ')}: ${what}, closed ${hide}`
        await withApp({ account: 'pro', tabBar: 'ios', ...look }, async (page) => {
          const sent = []
          page.on('request', (request) => request.method() === 'POST' && new URL(request.url()).pathname === '/rest/v1/wines' && sent.push(request.postDataJSON()))
          await typeWine(page, 'Plain Creek')
          await details(page).click()
          if (line) await row(page, line).click()
          if (line === 'Had it again') await page.getByRole('button', { name: 'Add a date' }).click()
          const field = page.locator('.wine-form-modal').getByLabel(label, { exact: true })
          await field.fill(bad)
          if (hide.includes('line')) await row(page, line).click()
          if (hide.includes('More')) await details(page).click()
          assert.equal(await field.isVisible(), false, where)

          // Twice: closing it again without putting it right doesn't get past it.
          for (let time = 0; time < 2; time++) {
            await save(page)
            await page.locator('.wine-form-modal .form-error').filter({ hasText: words }).waitFor({ timeout: 3000 }).catch(() => assert.fail(`${where}: nothing said`))
            assert.ok(await inView(field), `${where}: in view`)
            assert.ok(await field.evaluate((el) => el === document.activeElement), `${where}: has the focus`)
            if (time === 0) await details(page).click()
          }
          assert.equal(sent.length, 0, `${where}: not sent`)

          await field.fill(good)
          assert.equal(await page.locator('.wine-form-modal .form-error').count(), 0, `${where}: the message goes`)
          await save(page)
          await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
          assert.equal(sent.length, 1, `${where}: saved`)
        })
      }
    }
  }
}
