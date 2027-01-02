import assert from 'node:assert/strict'
import { later, fillEmail, submit, tab, withApp } from '../check-helpers.mjs'

export const name = 'A label’s photo is read once, for the wine it was taken for: whichever way the form closes, the next form sends nothing and has nothing of it (#1016)'

const LABEL = { status: 200, body: { label: { name: 'Hill House', winery: 'Hill Estate', vintage: 2019, varietal: 'Merlot', region: 'Oregon', type: 'Red', uncertain: [] }, remaining: 3 } }
const form = (page) => page.locator('.wine-form-modal')
const discard = (page) => page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
const gone = (page) => form(page).waitFor({ state: 'detached' })

async function scan(page) {
  await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Scan label' }).click()])
  await chooser.setFiles({ name: 'label.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 200 } }) })
  await page.locator('.read-wine h3').waitFor()
}
async function closeReveal(page) {
  const reveal = page.locator('.rank-reveal-panel')
  if (await reveal.waitFor({ timeout: 900 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
}
const save = (page) => page.locator('.wine-form-submit').click()
/** Opens another wine to edit, long enough for a photo to be sent and read. Gives its fields. */
async function editAnother(page) {
  await tab(page, 'Cellar')
  const card = page.locator('.wine-card').filter({ hasNotText: 'Hill House' }).first()
  await card.waitFor()
  await card.click()
  await page.locator('.wine-detail-sheet').getByRole('button', { name: /^Edit/ }).first().click()
  await form(page).waitFor()
  await later(1200)
  assert.equal(await page.locator('.ai-consent-sheet').count(), 0, 'no question about a photo')
  return form(page).evaluate((el) => ({ read: el.querySelectorAll('.read-wine').length, words: [...el.querySelectorAll('input')].map((input) => input.value).join(' ') }))
}

export const check = async () => {
  let sent = []
  const routes = { 'POST /functions/v1/scan-label': ({ headers }) => {
    sent.push(headers.authorization)
    return LABEL
  } }
  const untouched = async (page, how) => {
    const { read, words } = await editAnother(page)
    assert.equal(sent.length, 1, `${how}: one photo, one request`)
    assert.equal(read, 0, `${how}: no scanned wine on the next one`)
    assert.doesNotMatch(words, /Hill|Oregon/, `${how}: nothing of it in the next wine`)
  }

  const ways = {
    save: async (page) => { await save(page); await gone(page); await closeReveal(page) },
    Close: async (page) => { await form(page).getByRole('button', { name: 'Close' }).first().click(); await discard(page); await gone(page) },
    Escape: async (page) => { await page.keyboard.press('Escape'); await discard(page); await gone(page) },
    'a tab tap': async (page) => {
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'More' }).click()
      await discard(page)
      await gone(page)
    },
  }
  for (const [how, close] of Object.entries(ways)) {
    sent = []
    await withApp({ account: 'pro', tabBar: 'ios', routes }, async (page) => {
      await scan(page)
      await close(page)
      await untouched(page, how)
    })
  }

  // The duplicate question's two ways out, for a wine scanned twice.
  for (const way of ['View the wine', 'I had it again']) {
    await withApp({ account: 'pro', tabBar: 'ios', routes }, async (page) => {
      await scan(page)
      await ways.save(page)
      sent = []
      await scan(page)
      await save(page)
      await page.locator('.duplicate-wine-dialog').getByRole('button', { name: way }).click()
      await gone(page)
      await closeReveal(page)
      await untouched(page, `the duplicate question, ${way}`)
    })
  }

  // The same from a new sign-in.
  sent = []
  await withApp({ account: 'pro', emailAccount: 'pro', tabBar: 'ios', routes }, async (page) => {
    await scan(page)
    await ways.save(page)
    await later(1500)
    await tab(page, 'More')
    const settings = page.getByRole('button', { name: /^(Account )?[Ss]ettings/ })
    if (await settings.count()) await settings.first().click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.locator('.auth-choices').waitFor({ timeout: 8000 })
    await fillEmail(page)
    await submit(page)
    await page.locator('.tabs-dock').waitFor({ state: 'attached', timeout: 15_000 })
    await untouched(page, 'a new sign-in')
  })
}
