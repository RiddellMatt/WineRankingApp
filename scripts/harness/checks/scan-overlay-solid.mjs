import assert from 'node:assert/strict'
import { later, looks, scanMenuPhoto, withApp } from '../check-helpers.mjs'

export const name = 'scan: the wait is a solid screen with the whole photo clear, nothing of the page or sheet behind shows, and it says only what is known, also when it takes long (#804, #1017)'

const overlay = (page) => page.locator('.scan-pour-overlay')
const held = () => new Promise(() => {})

/** The screen is the same whether the app behind the overlay is shown or not. */
async function assertSolid(page, where) {
  // The glass keeps pouring. Held still, so that only the page behind can make a difference.
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.pause()
    for (const svg of document.querySelectorAll('.scan-pour-overlay svg')) svg.pauseAnimations()
  })
  const shown = await page.screenshot()
  assert.ok(shown.equals(await page.screenshot()), `${where}: the overlay must hold still to be compared`)
  const style = await page.addStyleTag({ content: 'body > *:not(.scan-pour-overlay):not(#harness-tab-bar) { visibility: hidden !important } body, html { background: #0f0 !important }' })
  const hidden = await page.screenshot()
  await style.evaluate((el) => el.remove())
  assert.ok(shown.equals(hidden), `${where}: the page behind shows through`)
}

/** The photo as the person took it: whole, on screen, above the words, with nothing that dims or blurs it. */
async function assertPhotoClear(page, where) {
  const found = await overlay(page).evaluate((root) => {
    const photo = root.querySelector('.scan-pour-preview img')
    const box = photo.getBoundingClientRect()
    const styles = []
    for (let el = photo; el !== root.parentElement; el = el.parentElement) styles.push(getComputedStyle(el))
    return {
      loaded: photo.naturalWidth > 0,
      ratio: box.width / box.height / (photo.naturalWidth / photo.naturalHeight),
      inside: box.top >= 0 && box.left >= 0 && box.right <= innerWidth,
      aboveWords: box.bottom <= root.querySelector('.scan-pour-message').getBoundingClientRect().top,
      height: box.height,
      plain: styles.every(({ filter, opacity }) => filter === 'none' && opacity === '1'),
    }
  })
  assert.ok(found.loaded && found.inside && found.aboveWords && found.plain && found.height >= 60, `${where}: ${JSON.stringify(found)}`)
  assert.ok(Math.abs(found.ratio - 1) < 0.02, `${where}: the photo is stretched or cut`)
}

const kinds = {
  menu: { says: 'Reading the menu…', start: (page) => scanMenuPhoto(page, 'menu') },
  shelf: { says: 'Reading the shelf…', start: (page) => scanMenuPhoto(page, 'shelf') },
  label: {
    start: async (page) => {
      await page.locator('[aria-label="Tab bar"] button').filter({ hasText: 'Add' }).click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      const photo = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 600, height: 800 }).toDataURL('image/png').split(',')[1])
      await page.locator('.scan-box input[type=file]').first().setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
    },
  },
}

export const check = async () => {
  for (const look of looks) {
    for (const [kind, { says, start }] of Object.entries(kinds)) {
      const where = `${kind}, ${Object.values(look).join(' ')}`
      const routes = { 'POST /functions/v1/scan-menu': held, 'POST /functions/v1/scan-label': held }
      await withApp({ account: 'pro', tabBar: 'ios', ...look, routes }, async (page) => {
        await start(page)
        await overlay(page).locator('.scan-pour-preview img').waitFor()
        await page.waitForFunction(() => document.querySelector('.scan-pour-preview img')?.complete)
        await later(300)
        const message = overlay(page).locator('.scan-pour-message')
        if (says) assert.equal(await message.innerText(), says, where)
        await assertSolid(page, where)
        await assertPhotoClear(page, where)
        // Before the photo is sent there is none to show: the overlay stands alone.
        const photo = await page.addStyleTag({ content: '.scan-pour-preview { display: none !important }' })
        await assertSolid(page, `${where}, no photo`)
        await photo.evaluate((el) => el.remove())
        // The longer words come by themselves, after ten seconds and not before.
        if (says && look.size === '375x667' && look.theme === 'red' && look.textScale === 100) {
          await later(4000)
          assert.equal(await message.innerText(), says, `${where}: nothing else is known yet`)
          await message.getByText('Still reading…').waitFor({ timeout: 15_000 })
          assert.equal(await overlay(page).getAttribute('aria-label'), 'Still reading…', where)
        }
      })
    }
  }
}
