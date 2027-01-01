import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { later, tab, typeWine, wineCard, withApp } from '../check-helpers.mjs'

export const name = 'rating: the first score of a saved wine shows where it ranks, and only an edit that takes first place asks to share (#1118)'

const sizes = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))
const shots = process.env.REVEAL_SHOTS
const reveal = (page) => page.locator('.rank-reveal-panel[aria-labelledby="rank-reveal-title"]')
const share = (page) => page.getByRole('dialog').filter({ has: page.locator('#share-sheet-title') })

async function save(page) {
  await page.locator('.wine-form-submit').click()
  await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
}
async function rate(page, key) {
  const slider = page.locator('.wine-form-modal').getByRole('slider', { name: /Enjoyment/ })
  await slider.press(key)
  await save(page)
}
/** Whichever sheet the save opens: the reveal, or the share sheet. */
async function opened(page) {
  await reveal(page).or(share(page)).first().waitFor({ timeout: 5000 })
  return (await share(page).count()) ? 'share' : 'reveal'
}
const title = (page) => page.locator('#rank-reveal-title').innerText()
const lead = (page) => reveal(page).locator('.rank-reveal-lead').innerText()

/** Every button and line of the sheet is on the screen, and none is cut off at the side. */
async function fits(page, where) {
  const faults = await reveal(page).evaluate((panel) => [...panel.querySelectorAll('h2, p, button, li')].flatMap((element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect()
    return top < 0 || bottom > innerHeight + 1 || left < 0 || right > innerWidth + 1 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent] : []
  }))
  assert.deepEqual(faults, [], `${where}: off the screen or cut off`)
}
async function shot(page, file) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: `${shots}/${file}.png` })
}

export const check = async () => {
  for (const look of sizes) {
    const at = `${look.size} ${look.theme} ${look.textScale}%`
    const file = `${look.size}-${look.theme}-${look.textScale}`
    // A new guest's first wine.
    await withApp({ account: 'signed-out', ...look }, async (page) => {
      await page.getByRole('button', { name: /Try it first/ }).click()
      await page.locator('.tabs-dock').waitFor()
      await typeWine(page, 'Chianti')
      await save(page)
      assert.equal(await opened(page), 'reveal', at)
      assert.equal(await title(page), 'Saved to your cellar', at)
      assert.equal(await lead(page), 'Rate it to start your ranking.', at)
      await fits(page, `${at}, saved`)
      await shot(page, `${file}-saved`)
      await reveal(page).getByRole('button', { name: 'Rate it now' }).click()
      await rate(page, 'End')
      assert.equal(await opened(page), 'reveal', `${at}: a share sheet opened by itself`)
      assert.equal(await title(page), 'Your first ranked wine', at)
      await fits(page, `${at}, first`)
      await shot(page, `${file}-first`)
      await reveal(page).getByRole('button', { name: 'Done' }).click()
      // The next one has a wine to rank against.
      await typeWine(page, 'Barbera')
      await save(page)
      assert.equal(await opened(page), 'reveal', at)
      assert.equal(await lead(page), 'Rate it to see where it ranks against your other wines.', at)
    })
    // An account: rated later, from the wine's own sheet.
    await withApp({ account: 'pro', ...look }, async (page) => {
      await page.waitForLoadState('networkidle')
      await typeWine(page, 'Later Rated')
      await save(page)
      assert.equal(await opened(page), 'reveal', at)
      assert.equal(await lead(page), 'Rate it to see where it ranks against your other wines.', at)
      await reveal(page).getByRole('button', { name: 'Done' }).click()
      await tab(page, 'Cellar')
      await wineCard(page, 'Later Rated').click()
      await page.getByRole('button', { name: 'Rate it', exact: true }).click()
      await rate(page, 'End')
      assert.equal(await opened(page), 'reveal', `${at}: a share sheet opened by itself`)
      assert.equal(await title(page), 'Your new #1', at)
      await fits(page, `${at}, ranked`)
      await shot(page, `${file}-ranked`)
    })
  }
  // A wine that had a score: first place asks to share, as before, and any other change opens nothing.
  await withApp({ account: 'pro' }, async (page) => {
    await page.waitForLoadState('networkidle')
    const edit = async (key) => {
      await wineCard(page, 'Catena Malbec').click()
      await page.locator('.wine-detail-sheet').getByRole('button', { name: /^Edit/ }).first().click()
      await rate(page, key)
    }
    await edit('ArrowUp')
    await later(1500)
    assert.deepEqual([await reveal(page).count(), await share(page).count()], [0, 0], 'a small change opened a sheet')
    await edit('End')
    assert.equal(await opened(page), 'share', 'an edit that takes first place')
    assert.equal(await reveal(page).count(), 0)
  })
}
