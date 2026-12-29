import assert from 'node:assert/strict'
import { buyPro, closePro, goProFromImport, importSheet, importTitle, later, looks, pickImport, proSheetOf, withImport } from '../check-helpers.mjs'

export const name = 'import: the Pro sheet is above it and can be used at every size, and a tab tap closes only the Pro sheet (#877)'

/** Buttons and links of the sheet that can't be scrolled into view whole, or that something else covers there. */
const faults = (sheet) => sheet.evaluate((element) => [...element.querySelectorAll('button, a')].flatMap((control) => {
  // "Go to plans" hides itself once the plans are in view.
  if (control.disabled || getComputedStyle(control).pointerEvents === 'none' || !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return []
  control.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  const { left, right, top, bottom } = control.getBoundingClientRect()
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
  const whole = left >= -0.5 && right <= innerWidth + 0.5 && top >= -0.5 && bottom <= innerHeight + 0.5
  return whole && control.contains(hit) ? [] : [control.innerText || control.ariaLabel]
}))
/** The sheet's words that a toast or a badge hides, now and a moment later. */
async function hidden(page) {
  await later(1200)
  return importSheet(page).evaluate((element) => [...element.querySelectorAll('h2, p')].filter((words) => {
    const { left, right, top, bottom } = words.getBoundingClientRect()
    // Not its very top: the grabber can be dragged from there.
    return [0.4, 0.9].some((part) => !words.contains(document.elementFromPoint((left + right) / 2, top + (bottom - top) * part)))
  }).map((words) => words.innerText))
}
const shot = async (page, what, where) => {
  if (!process.env.HARNESS_SHOTS) return
  await later(350)
  await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/877-${where}-${what}.png` })
}
const tapTab = (page, tab) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: tab, exact: true }).click()
const highlighted = (page) => page.getByRole('navigation', { name: 'Tab bar' }).locator('[aria-current]').innerText()

const all = [...looks, ...['red', 'white'].map((theme) => ({ size: '430x932', theme, textScale: 150 }))]
export const check = async () => {
  for (const { size, theme, textScale } of all) {
    const where = `${size}-${theme}-${textScale}`
    // The whole way, without the tab bar: it is drawn over everything here, and under the sheets on no phone.
    await withImport({ size, theme, textScale, server: { cellar: 15 } }, async (page, server) => {
      await pickImport(page)
      await shot(page, '1-preview', where)
      await goProFromImport(page)
      await shot(page, '2-pro-over-import', where)
      assert.deepEqual(await faults(proSheetOf(page)), [], `${where}: the Pro sheet`)
      await closePro(page)
      await shot(page, '3-closed', where)
      assert.deepEqual(await faults(importSheet(page)), [], `${where}: back on the import`)
      await goProFromImport(page)
      // One came in on another phone, so the sheet has the most to say.
      server.add(7)
      await buyPro(page)
      await importTitle(page, 'Added 29 wines')
      assert.deepEqual(await hidden(page), [], `${where}: added`)
      await shot(page, '4-added', where)
      assert.deepEqual(await faults(importSheet(page)), [], `${where}: added`)
    })
    await withImport({ size, theme, textScale, server: { cellar: 15 } }, async (page, server) => {
      await pickImport(page)
      await goProFromImport(page)
      server.pro()
      for (let n = 0; n < 30; n++) server.add(n)
      await buyPro(page)
      await importTitle(page, 'Already in your cellar')
      assert.deepEqual(await hidden(page), [], `${where}: already there`)
      await shot(page, '6-already', where)
      assert.deepEqual(await faults(importSheet(page)), [], `${where}: already there`)
    })
    await withImport({ size, theme, textScale, linked: false }, async (page) => {
      await pickImport(page)
      await goProFromImport(page)
      await buyPro(page)
      await importTitle(page, "Your wines aren't in yet")
      assert.deepEqual(await hidden(page), [], `${where}: not yet`)
      await shot(page, '5-not-yet', where)
      assert.deepEqual(await faults(importSheet(page)), [], `${where}: not yet`)
      // Then how to link Pro.
      await importSheet(page).getByRole('button', { name: 'See my cellar' }).click()
      await page.locator('.toast').filter({ hasText: "We couldn't link it to your account yet." }).waitFor()
    })
    // The iPhone's own tab bar.
    await withImport({ size, theme, textScale, tabBar: 'ios', nativeTabs: true }, async (page) => {
      await pickImport(page)
      for (const tab of ['Stats', 'More']) {
        await goProFromImport(page)
        await tapTab(page, tab)
        await proSheetOf(page).waitFor({ state: 'detached' })
        await later(300)
        assert.deepEqual([await importSheet(page).count(), await highlighted(page)], [1, 'More'], `${where}: ${tab}`)
      }
      await tapTab(page, 'Stats')
      await importSheet(page).waitFor({ state: 'detached' })
      assert.equal(await highlighted(page), 'Stats', where)
    })
  }
}
