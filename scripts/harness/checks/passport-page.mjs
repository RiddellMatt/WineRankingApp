import assert from 'node:assert/strict'
import { createBackend, NOW, USER_ID, withRows } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'passport: opens from Profile with nine stamps on a small phone, a stamp, a ring, a friend and Back work, friends failing leaves it whole, and an empty one opens the form; it fits every size, theme and large text (#1013)'

const person = (n) => `33333333-0000-4000-8000-${String(n).padStart(12, '0')}`
const FRIENDS = [
  { id: person(1), display_name: 'Alex Moreau', avatar_url: null, taste_prior: null },
  { id: person(2), display_name: 'Maximiliana Featherstonehaugh-Cholmondeley', avatar_url: null, taste_prior: null },
]
const PLACES = ['Husk, Charleston, SC', 'FIG, Charleston, SC', 'Rome, Italy', 'Brooklyn, New York', '']

/** So every colour of ink is on the page. */
const TYPES = { 'Mendoza, Argentina': 'Orange', 'South Australia': 'Rosé' }
/** A region without a country, and the longest name a stamp can carry. */
const REGIONS = { California: 'Old Cellar', 'Red Mountain, Washington': 'Mostar, Bosnia and Herzegovina' }

const usual = createBackend({ account: 'pro' })
/** The usual cellar, drunk in a few places. Friends have a share of it; `friends: null` fails to load them. */
const routes = ({ friends = FRIENDS, rows = (all) => all } = {}) => ({
  'GET /rest/v1/friendships': () => friends
    ? { status: 200, body: friends.map(({ id }, n) => ({ id: person(11 + n), requester_id: USER_ID, addressee_id: id, status: 'accepted', created_at: new Date(NOW).toISOString() })) }
    : { status: 500, body: { message: 'down' } },
  'POST /rest/v1/rpc/friend_profiles': () => ({ status: 200, body: friends ?? [] }),
  'GET /rest/v1/wines': async (request) => {
    const asked = request.url.searchParams.get('user_id') ?? ''
    const friend = FRIENDS.findIndex(({ id }) => asked.includes(id))
    const own = new URL(request.url)
    if (friend >= 0) own.searchParams.set('user_id', `eq.${USER_ID}`)
    const answer = await usual.handle({ ...request, url: own })
    if (!Array.isArray(answer?.body)) return friend >= 0 ? { status: 200, body: [] } : undefined
    const all = answer.body.map((row, n) => ({ ...row, type: TYPES[row.region] ?? row.type, region: REGIONS[row.region] ?? row.region, purchased_at: row.status === 'tried' ? PLACES[n % PLACES.length] : '' }))
    return withRows(answer, friend >= 0 ? all.slice(0, 4 - friend * 3).map((row) => ({ ...row, user_id: FRIENDS[friend].id })) : rows(all))
  },
})

const shot = async (page, file) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/passport-${file.replaceAll(/[ %]+/g, '-')}.png` })
}
const open = async (page) => {
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Passport', exact: true }).click()
  await page.locator('.wine-passport').waitFor()
}
const heading = (page) => page.locator('.header-page-title').innerText()

/** Whether a sheet's button shows whole, without scrolling to it. */
const inView = (button) => button.evaluate((element) => {
  const box = element.getBoundingClientRect()
  const at = document.elementFromPoint(box.left + box.width / 2, box.bottom - 3)
  return box.top >= 0 && box.bottom <= innerHeight && element.contains(at)
})

/** Everything wrong with the page as drawn: past the edge, cut, on top of each other, small to tap, or faint. */
const faults = (page) => page.evaluate(() => {
  const found = []
  const root = document.querySelector('.wine-passport')
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const over = (colors) => {
    canvas.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb) => {
    const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const button of root.querySelectorAll('button')) {
    const { offsetWidth: w, offsetHeight: h } = button
    if (w < 44 || h < 44) found.push(`${button.textContent}: ${w}x${h}px to tap`)
  }
  for (const element of root.querySelectorAll('*')) {
    const text = [...element.childNodes].filter((node) => node.nodeType === 3 && node.data.trim())
    if (!text.length) continue
    const words = element.textContent.trim()
    const range = document.createRange()
    range.selectNodeContents(element)
    const box = range.getBoundingClientRect()
    if (box.left < 0 || box.right > innerWidth + 0.5) found.push(`${words}: past the edge`)
    if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline') found.push(`${words}: cut`)
    if (element.closest('.passport-stamp-flag, [class*="avatar"]')) continue
    const grounds = []
    for (let at = element; at; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor)
    // A stamp's own fill, and the page's fine lines at their darkest.
    const stamp = element.closest('.passport-stamp')
    const page = element.closest('.passport-page')
    if (page && !element.closest('.btn')) grounds.push(getComputedStyle(page, '::before').backgroundColor.replace(/^rgb\((.*)\)$/, 'rgba($1, 0.13)'))
    if (stamp) {
      const frame = getComputedStyle(stamp.querySelector('svg'))
      grounds.push(`color-mix(in srgb, ${frame.fill} ${frame.fillOpacity * 100}%, transparent)`)
    }
    const ground = over(['#fff', ...grounds])
    const ink = over([`rgb(${ground.join(' ')})`, getComputedStyle(element).color])
    const [a, b] = [light(ground), light(ink)].sort((x, y) => y - x)
    const contrast = (a + 0.05) / (b + 0.05)
    if (contrast < 4.5) found.push(`${words}: contrast ${contrast.toFixed(2)}`)
  }
  const boxes = [...root.querySelectorAll('.passport-stamp-grid > li, .passport-seals > li')].map((item) => item.getBoundingClientRect())
  boxes.forEach((a, n) => boxes.slice(n + 1).forEach((b) => {
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) found.push('two marks overlap')
  }))
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page scrolls sideways')
  return found
})

const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))

export const check = async () => {
  for (const look of LOOKS) {
    const where = `${look.size} ${look.theme} ${look.textScale}%`
    await withApp({ ...look, account: 'pro', tabBar: 'ios', routes: routes() }, async (page) => {
      await page.getByRole('button', { name: 'Profile', exact: true }).click()
      await page.locator('.passport-entry').waitFor()
      await shot(page, `card ${where}`)
      await open(page)
      assert.equal(await heading(page), 'Passport', where)
      assert.match(await page.locator('#passport-stamps-title').innerText(), /^\d+ countries so far$/)
      await page.getByRole('button', { name: /^Alex Moreau/ }).waitFor()
      await shot(page, `top ${where}`)
      assert.equal(await page.locator('.passport-ink-key span').count(), 7, `${where}: a key for each colour`)
      assert.match(await page.locator('.passport-ink-key').innerText(), /^Tap a stamp for its wines\./, where)
      assert.match(await page.locator('.passport-stamps-card .passport-head .passport-note').innerText(), /^Stamped by 23 of your 24 wines\. 1 has no country we recognize\.$/, where)
      if (look.size === '375x667' && look.textScale === 100) {
        const bar = await page.locator('#harness-tab-bar').evaluate((element) => element.getBoundingClientRect().top)
        const whole = await page.locator('.passport-stamp').evaluateAll((stamps, top) => stamps.filter((stamp) => stamp.getBoundingClientRect().bottom <= top).length, bar)
        assert.ok(whole >= 9, `${where}: ${whole} whole stamps above the tab bar`)
      }
      await page.evaluate(() => { navigator.share = async (sent) => { window.shared = sent } })
      await page.getByRole('button', { name: 'Share', exact: true }).click()
      assert.match(await page.evaluate(() => window.shared.text), /^I lead my friends on wines logged\. https:/, `${where}: Share`)
      await page.getByRole('button', { name: /^Show \d+ more$/ }).first().click()
      assert.equal(await page.locator('.passport-seal').count() + await page.locator('.passport-next').count(), 14, `${where}: every journey`)
      assert.deepEqual(await faults(page), [], where)
      if (process.env.HARNESS_SHOTS) {
        for (const id of ['passport-journeys-title', 'monthly-challenge-title', 'passport-origins-title', 'passport-drank-title']) {
          await page.locator(`#${id}`).evaluate((element) => element.scrollIntoView({ block: 'start' }))
          await shot(page, `${id} ${where}`)
        }
      }
      const last = page.locator('.passport-ledger > div').last()
      await page.locator('.content').evaluate((content) => content.scrollTo(0, content.scrollHeight))
      await assertClearOfTabBar(last)

      // A stamp's wines, then a ring's: what the journey needs.
      const austria = page.locator('.passport-stamp').filter({ hasText: 'Austria' })
      const stamped = await austria.locator('.passport-stamp-date').innerText()
      await austria.click()
      const sheet = page.locator('.stamp-wines-modal')
      assert.match(await sheet.innerText(), /Austria[\s\S]*1 wine[\s\S]*Federspiel/, where)
      // Its one wine is the one it is dated by.
      assert.equal(await sheet.locator('.stamp-wine-when').innerText(), stamped, `${where}: one date`)
      await sheet.getByRole('button', { name: 'Done' }).click()
      await sheet.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: /^Mosel March, 1 of 3 logged/ }).click()
      assert.match(await sheet.innerText(), /Mosel March[\s\S]*Log 3 tried wines from the Mosel\. 1 of 3 so far[\s\S]*Kabinett/, where)
      await shot(page, `ring ${where}`)
      await sheet.getByRole('button', { name: 'Close' }).click()
      await sheet.waitFor({ state: 'detached' })
      // The journey with the most wines listed: its action shows without scrolling.
      await page.locator('.passport-next').click()
      await sheet.locator('.stamp-wine-row').first().waitFor()
      // The sheet rises into place.
      await sheet.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
      assert.ok(await inView(sheet.getByRole('button', { name: 'Log a wine' })), `${where}: Log a wine in view`)
      await shot(page, `journey ${where}`)
      await sheet.getByRole('button', { name: 'Close' }).click()
      await sheet.waitFor({ state: 'detached' })

      await page.locator('.nav-back').click()
      await page.locator('.profile-panel').waitFor()
      // Back finds the tab it left.
      const badges = page.locator('.profile-panel').getByRole('button', { name: 'Badges', exact: true })
      await badges.click()
      await open(page)
      await page.locator('.nav-back').click()
      await page.locator('.profile-panel').waitFor()
      assert.match(await badges.getAttribute('class'), /\bactive\b/, `${where}: Back to Badges`)
      await open(page)
      await page.getByRole('button', { name: /^Alex Moreau, .*Open their cellar$/ }).click()
      await page.locator('.header-page-title', { hasText: "Alex Moreau's cellar" }).waitFor()
    })
  }

  // Friends that don't load leave the rest whole, and can be asked for again.
  const broken = { friends: null }
  await withApp({ account: 'pro', tabBar: 'ios', routes: { ...routes(), 'GET /rest/v1/friendships': (request) => routes(broken)['GET /rest/v1/friendships'](request) } }, async (page) => {
    await open(page)
    await page.getByText('Couldn’t load your friends.').waitFor()
    assert.ok(await page.locator('.passport-stamp').count() >= 9)
    assert.deepEqual(await faults(page), [])
    broken.friends = FRIENDS
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByRole('button', { name: /^Alex Moreau/ }).waitFor()
  })

  // No wine has a country we know: the words go with the button. A finished journey with no wines left says so.
  const unmatched = {
    ...routes({ friends: [], rows: (all) => all.map((row) => ({ ...row, region: '' })) }),
    'GET /rest/v1/user_journey_completions': () => ({ status: 200, body: [{ journey_id: 'mosel' }] }),
  }
  await withApp({ account: 'pro', tabBar: 'ios', routes: unmatched }, async (page) => {
    await open(page)
    assert.match(await page.locator('#passport-stamps-title ~ .passport-note').innerText(), /Log a wine with its region and that country is stamped here\.$/)
    await page.getByRole('button', { name: 'Log a wine', exact: true }).waitFor()
    await page.getByRole('button', { name: /^Mosel March, Finished/ }).click()
    const sheet = page.locator('.stamp-wines-modal')
    assert.match(await sheet.innerText(), /Finished\.[\s\S]*None of your wines count toward it now\./)
    assert.doesNotMatch(await sheet.innerText(), /None yet/)
  })

  // Nothing logged: one action, and it opens the form over the Passport.
  for (const look of LOOKS) {
    const where = `empty ${look.size} ${look.theme} ${look.textScale}%`
    await withApp({ ...look, account: 'free', tabBar: 'ios', routes: routes({ friends: [], rows: () => [] }) }, async (page) => {
      await open(page)
      const first = page.getByRole('button', { name: 'Log your first wine' })
      await assertClearOfTabBar(first)
      assert.deepEqual(await faults(page), [], where)
      await shot(page, where)
      await first.click()
      await page.locator('.wine-form-modal').waitFor()
      await page.locator('.wine-form-modal').getByRole('button', { name: /^(Close|Cancel)/ }).first().click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
      assert.equal(await heading(page), 'Passport', where)
    })
  }
}
