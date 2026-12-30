import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { NOW, USER_ID, wineRow } from '../backend.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'a tried wine with no score: "Not rated" on its card, "Rate it" opens the form at the rating, then it ranks and can be shared; words only in a friend\'s cellar, and never 0/10 (#939)'

const PORT = '10 Year Old Tawny Port'
const FRIEND = '33333333-0000-4000-8000-000000000001'
const DASH = '—'
const TWO_TRIED = [wineRow(0, 'tried', FRIEND, NOW), wineRow(11, 'tried', FRIEND, NOW)]
/** Their cellar shows what they want to try only while they've tried nothing. */
const ONE_TO_TRY = [wineRow(0, 'wishlist', FRIEND, NOW)]
const friendWith = (friendWines) => ({
  'GET /rest/v1/friendships': [{ id: '33333333-0000-4000-8000-000000000011', requester_id: USER_ID, addressee_id: FRIEND, status: 'accepted', created_at: new Date(NOW).toISOString() }],
  'POST /rest/v1/rpc/friend_profiles': [{ id: FRIEND, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
  'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(FRIEND) ? { status: 200, body: friendWines } : undefined),
})

const card = (page, wine) => page.locator('.wine-card', { hasText: wine })
const sheet = (page) => page.locator('.wine-detail-sheet')
const noZero = async (page, where) => assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /(^|[^\d.])0(\.0)?\/10/, `${where}: 0/10`)
async function openFriend(page) {
  await tab(page, 'Social')
  await page.getByRole('button', { name: /^Friends/ }).first().click()
  await page.getByRole('button', { name: 'View cellar' }).click()
}
/** Nothing passes the edge of the screen, or of the card or sheet it is in. */
const fits = async (locator, where) => assert.equal(
  await locator.evaluate((box) => [...box.querySelectorAll('p, h2, h3, button')].filter((el) => {
    const [part, whole] = [el.getBoundingClientRect(), box.getBoundingClientRect()]
    return part.width > 0 && (part.right > whole.right + 0.5 || part.left < whole.left - 0.5)
  }).map((el) => el.textContent).join(', ')), '', `${where}: cut off`)

/** At 150% text the words take no more width than the heart under them, as main's dash did, so the name keeps its room. */
async function leavesTheName(wine, look, where) {
  if (look.textScale !== 150) return
  const [side, heart] = await wine.evaluate((box) => ['.wine-side', '.wine-favorite-btn'].map((part) => box.querySelector(part).getBoundingClientRect().width))
  assert.ok(side <= heart + 0.5, `${where}: "Not rated" takes ${side}px of the card, the heart ${heart}px`)
}

export const check = async () => {
  const shows = [...looks]
  const walk = async (look) => {
    const where = Object.values(look).join(' ')
    const shot = async (page, what) => {
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${what}-${where.replaceAll(' ', '-')}.png` })
    }
    await withApp({ ...look, account: 'pro', tabBar: 'ios', routes: friendWith(TWO_TRIED) }, async (page) => {
      const port = card(page, PORT)
      await port.scrollIntoViewIfNeeded()
      assert.equal(await port.locator('.wine-side p').innerText(), 'Not rated', where)
      await fits(port, where)
      await leavesTheName(port, look, where)
      await port.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await shot(page, '1-card')
      await noZero(page, `${where}, cellar`)

      await port.locator('.wine-main').click()
      const summary = sheet(page).locator('.wine-detail-summary')
      assert.match(await summary.innerText(), /^Not rated yet\s+Rate it/, where)
      assert.equal(await sheet(page).getByRole('button', { name: /^Share/ }).count(), 0, where)
      await fits(sheet(page), where)
      await shot(page, '2-sheet')
      await noZero(page, `${where}, sheet`)

      // Once with the sheets sliding: the form measures itself while it comes up.
      if (look.size === '430x932' && look.theme === 'white') await page.emulateMedia({ reducedMotion: 'no-preference' })
      await sheet(page).getByRole('button', { name: 'Rate it' }).click()
      const form = page.locator('.wine-form-modal')
      const slider = form.getByRole('slider', { name: 'Enjoyment' })
      await slider.waitFor()
      // Without scrolling: the whole rating block, clear of the pinned header and Save.
      await page.waitForFunction(() => {
        const [body, rating] = ['.wine-form-body', '.form-ratings-quick'].map((part) => document.querySelector(part).getBoundingClientRect())
        return rating.top >= body.top - 0.5 && (rating.bottom <= body.bottom + 0.5 || Math.abs(rating.top - body.top) < 1)
      }, null, { timeout: 5000 })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await shot(page, '3-form')
      await noZero(page, `${where}, form`)
      await slider.press('End')
      await form.locator('.wine-form-submit').click()
      await form.waitFor({ state: 'detached' })

      // Its first 10 takes first place, so the share card comes up by itself: close it.
      const share = page.locator('.share-sheet-panel')
      await share.waitFor()
      await share.getByRole('button', { name: 'Cancel' }).click()
      await share.waitFor({ state: 'detached' })
      assert.equal(await port.locator('.rank-badge').innerText(), '1', where)
      assert.match(await port.locator('.wine-side').innerText(), /^10\/10/, where)
      await port.locator('.wine-main').click()
      assert.equal(await sheet(page).getByRole('button', { name: `Share ${PORT}` }).count(), 1, where)
      assert.equal(await sheet(page).getByRole('button', { name: 'Rate it' }).count(), 0, where)
      await page.keyboard.press('Escape')
      await sheet(page).waitFor({ state: 'detached' })

      await openFriend(page)
      await port.waitFor()
      assert.equal(await port.locator('.wine-side p').innerText(), 'Not rated', `${where}, friend`)
      await leavesTheName(port, look, `${where}, friend`)
      assert.deepEqual(await page.locator('.wine-card .rank-badge').allInnerTexts(), ['1', '–'], `${where}, friend: no rank without a score`)
      await noZero(page, `${where}, friend`)
      await port.locator('.wine-main').click()
      assert.match(await summary.innerText(), /^Not rated yet/, `${where}, friend`)
      assert.equal(await sheet(page).getByRole('button', { name: 'Rate it' }).count(), 0, `${where}, friend`)
      await shot(page, '4-friend')
    })
  }
  await Promise.all([0, 1].map(async () => {
    for (let look; (look = shows.shift()); ) await walk(look)
  }))

  await withApp({ account: 'pro', routes: friendWith(ONE_TO_TRY) }, async (page) => {
    await openFriend(page)
    const toTry = card(page, 'Brunello di Montalcino')
    await toTry.waitFor()
    assert.equal(await toTry.locator('.wine-rating').innerText(), DASH, "a friend's wine to try is unchanged")
    assert.doesNotMatch(await toTry.innerText(), /Not rated/)
    await toTry.locator('.wine-main').click()
    await sheet(page).waitFor()
    assert.doesNotMatch(await sheet(page).innerText(), /Not rated|Rate it/)
  })

  // The dearest bottle has no score: Stats gives its price alone.
  await withApp({
    account: 'pro',
    routes: { 'GET /rest/v1/wines': () => {
      const body = Array.from({ length: FREE_WINE_LIMIT }, (_, n) => ({ ...wineRow(n, 'tried', USER_ID, NOW), ...(n === 11 ? { price: 400, bottle_price: 400 } : {}) }))
      return { status: 200, headers: { 'content-range': `*/${body.length}` }, body }
    } },
  }, async (page) => {
    await tab(page, 'Stats')
    const splurge = page.locator('.stat-feature', { hasText: 'Biggest splurge' })
    await splurge.waitFor()
    assert.match(await splurge.innerText(), /Biggest splurge · \$400 bottle$/)
    if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/5-stats.png` })
    await noZero(page, 'Stats')
    await splurge.click()
    await page.locator('.insights-leader-row').first().waitFor()
    await noZero(page, 'the top 3')
  })
}
