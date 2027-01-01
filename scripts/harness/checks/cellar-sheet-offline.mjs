import assert from 'node:assert/strict'
import { openApp } from '../index.mjs'

export const name = 'offline, the message stays off the sort and filter sheet’s buttons, at large text too (#1014)'

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))

/** Each of the sheet's footer buttons is what a finger touches at its corners and middle. */
async function clear(page, at) {
  // The message rises once it has measured the sheet.
  await page.waitForFunction(() => {
    const pill = document.querySelector('.offline-banner')?.getBoundingClientRect()
    const footer = document.querySelector('.cellar-view-footer')?.getBoundingClientRect()
    return pill && footer && (pill.bottom <= footer.top + 0.5 || pill.top >= footer.bottom - 0.5)
  }).catch(() => assert.fail(`${at}: the offline message lies over the sheet's buttons`))
  const covered = await page.locator('.cellar-view-footer .btn').evaluateAll((buttons) => buttons.filter((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect()
    return [[left + 12, top + 6], [right - 12, bottom - 6], [(left + right) / 2, (top + bottom) / 2]].some(([x, y]) => !button.contains(document.elementFromPoint(x, y)))
  }).map((button) => button.textContent))
  assert.deepEqual(covered, [], `${at}: covered`)
  // The message is still there, and the close button is still on screen.
  const close = await page.locator('.cellar-view-header button').boundingBox()
  assert.ok(close && close.y >= 0, `${at}: Close is off screen`)
}

async function walk(look) {
  const at = Object.values(look).join(' ')
  const page = await openApp({ ...look, account: 'pro', tabBar: 'ios' })
  try {
    await page.locator('.wine-card').first().waitFor()
    await page.context().setOffline(true)
    await page.locator('.cellar-order-btn').click()
    await clear(page, at)
    await page.locator('.cellar-view-option').filter({ hasText: 'White' }).click()
    await page.getByRole('button', { name: 'Clear filters' }).waitFor()
    await clear(page, `${at}, filtered`)
    // The end of the sheet scrolls clear of the message.
    await page.locator('.cellar-view-body').evaluate((body) => { body.scrollTop = body.scrollHeight })
    const { end, pill } = await page.evaluate(() => ({
      end: document.querySelector('.cellar-view-body > :last-child').getBoundingClientRect().bottom,
      pill: document.querySelector('.offline-banner').getBoundingClientRect().top,
    }))
    assert.ok(end <= pill, `${at}: the end of the sheet stays ${Math.round(end - pill)}px under the message`)
    await page.locator('.cellar-view-footer .btn.primary').click()
    await page.locator('.cellar-view-sheet').waitFor({ state: 'detached' })
  } finally {
    await page.close()
  }
}

export const check = async () => {
  const failed = []
  for (const look of LOOKS) await walk(look).catch((error) => failed.push(error.message))
  assert.equal(failed.length, 0, failed.join('\n'))
}
