import assert from 'node:assert/strict'
import { FREE_WINE_LIMIT } from '../../../src/config.ts'
import { NOW, USER_ID, wineRow } from '../backend.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'a tried wine with no score: "Not rated" on its card, "Rate it" opens the form at the rating, then it ranks and can be shared; words only in a friend\'s cellar, and never 0/10 (#939)'

const PORT = '10 Year Old Tawny Port'
const FRIEND = '33333333-0000-4000-8000-000000000001'
const TWO_TRIED = [wineRow(0, 'tried', FRIEND, NOW), wineRow(11, 'tried', FRIEND, NOW)]
const ONE_TO_TRY = [wineRow(0, 'wishlist', FRIEND, NOW)]
const friendWith = (friendWines) => ({
  'GET /rest/v1/friendships': [{ id: '33333333-0000-4000-8000-000000000011', requester_id: USER_ID, addressee_id: FRIEND, status: 'accepted', created_at: new Date(NOW).toISOString() }],
  'POST /rest/v1/rpc/friend_profiles': [{ id: FRIEND, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
  'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(FRIEND) ? { status: 200, body: friendWines } : undefined),
})

const card = (page, wine) => page.locator('.wine-card', { hasText: wine })
/** In a friend's cellar: a row of its own (#1018). */
const row = (page, wine) => page.locator('.cellar-row', { hasText: wine })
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

/** At 150% text the words take no more width than the control under them, as main's dash did, so the name keeps its room. */
async function leavesTheName(wine, look, where, words = '.wine-side', control = '.wine-favorite-btn') {
  if (look.textScale !== 150) return
  const [side, under] = await wine.evaluate((box, parts) => parts.map((part) => box.querySelector(part).getBoundingClientRect().width), [words, control])
  assert.ok(side <= under + 0.5, `${where}: "Not rated" takes ${side}px of the card, the control under it ${under}px`)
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

      // Its first score shows where it ranks, as for a wine scored while adding (#1118).
      const reveal = page.locator('.rank-reveal-panel')
      await reveal.getByText('Your new #1', { exact: true }).waitFor()
      assert.equal(await page.locator('.share-sheet-panel').count(), 0, where)
      await reveal.getByRole('button', { name: 'Done' }).click()
      await reveal.waitFor({ state: 'detached' })
      assert.equal(await port.locator('.rank-badge').innerText(), '1', where)
      assert.match(await port.locator('.wine-side').innerText(), /^10\/10/, where)
      await port.locator('.wine-main').click()
      assert.equal(await sheet(page).getByRole('button', { name: `Share ${PORT}` }).count(), 1, where)
      assert.equal(await sheet(page).getByRole('button', { name: 'Rate it' }).count(), 0, where)
      await page.keyboard.press('Escape')
      await sheet(page).waitFor({ state: 'detached' })

      await openFriend(page)
      const theirs = row(page, PORT)
      await theirs.waitFor()
      const words = theirs.locator('.cellar-row-side > :first-child')
      assert.equal(await words.innerText(), 'Not rated', `${where}, friend`)
      await fits(theirs, `${where}, friend`)
      await leavesTheName(theirs, look, `${where}, friend`, '.cellar-row-side > :first-child', '.cellar-row-side > :last-child')
      // Their one scored wine leads as number one; the other has no rank, because it has no score.
      assert.match(await page.locator('.cellar-best').innerText(), /number one/, `${where}, friend`)
      assert.equal(await page.locator('.cellar-row').count(), 2, `${where}, friend`)
      assert.equal(await theirs.locator('.cellar-row-rank').innerText(), '', `${where}, friend: no rank without a score`)
      assert.equal(await theirs.locator('.cellar-row-score').count(), 0, `${where}, friend`)
      await noZero(page, `${where}, friend`)
      await theirs.locator('.cellar-row-open').click()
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
    const toTry = row(page, 'Brunello di Montalcino')
    await toTry.waitFor()
    assert.equal(await toTry.locator('.score-text').count(), 0, "a friend's wine to try has no score")
    assert.doesNotMatch(await toTry.innerText(), /Not rated|\d\/10/)
    await toTry.locator('.cellar-row-open').click()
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
    assert.match(await splurge.innerText(), /^Biggest splurge\n[^\n]+\n\$400 bottle$/)
    if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/5-stats.png` })
    await noZero(page, 'Stats')
    await splurge.click()
    await page.locator('.insights-leader-row').first().waitFor()
    await noZero(page, 'the top 3')
  })
}
