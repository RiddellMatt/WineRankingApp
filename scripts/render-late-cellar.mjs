/**
 * Walks scan results made before the cellar has loaded (#569) in the real app: a
 * late cellar never moves the page, an offer floats above the tab bar, and the
 * tap gives what a scan made then would. A scan still running when the cellar
 * comes uses it. Another account never sees the results. The app header stays
 * on screen at every text size.
 * Run by hand, not by `npm test`: it uses the render harness
 * (docs/RENDER_HARNESS.md), which needs Playwright.
 *
 *   node scripts/render-late-cellar.mjs <screenshot folder>
 *   ONLY=header,ad runs the walks whose name starts with one of these
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKEND, SECOND_USER_ID, USER_ID, createBackend } from './harness/backend.mjs'
import { TAB_BAR_PX, finishSignIn, openApp } from './harness/index.mjs'

const [out = join(tmpdir(), 'late-cellar')] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

/** A quiz that loves Malbec, so the list is ranked without the cellar. */
const QUIZ = {
  version: 1, target: { sweetness: 5, tannin: 75, acidity: 40, body: 80, fizz: 20 },
  types: { Red: 7.5, White: 5.5, 'Rosé': 5.5, Sparkling: 4.5, Dessert: 5.5, Fortified: 5.5, Orange: 5.5 },
  grapes: { malbec: 8.5 }, adventure: 0.5, answers: { types: ['Red'], grapes: { malbec: 'love' } }, completedAt: 1,
}
const wine = (name, price, vintage = '2021') => ({ vintage, name, price })
const MENU = [
  wine('Orchard Bend Malbec', '$39'), { ...wine('Plain Creek Pinot Noir', '$48'), description: 'Cherry and spice' },
  wine('Hill House Grande Selection', '$52'), wine('House Pour', '$12'),
]
/** Longer than any screen. */
const LIST = [...MENU, ...['Second Row Merlot', 'Stone Gate Rioja', 'Back Row Sauvignon Blanc', 'Long Field Syrah', 'North Slope Riesling', 'Old Mill Zinfandel', 'River Bend Chardonnay', 'Red Door Tempranillo'].map((name, i) => wine(name, `$${30 + i}`))]
const SHELF = [MENU[0], MENU[3]]
const MORE = [MENU[2], wine('Second Row Merlot', '$30')]

const { body: rows } = await createBackend({ account: 'pro' }).handle({ method: 'GET', url: `${BACKEND}/rest/v1/wines?select=*&user_id=eq.${USER_ID}`, headers: {}, body: null })
/** The account's cellar: the Grande Selection at 9, one Merlot. */
const CELLAR = [['Hill House Grande Selection', '', 9], ['Old Mill Merlot', 'Merlot', 6]].map(([name, varietal, rating], i) => ({
  ...rows.filter((r) => r.status === 'tried')[i], name, winery: '', vintage: 2021, type: 'Red', varietal, region: '', rating, rating_enjoyment: rating,
}))

// A photo of a printed list, for the basic scan; any photo does for the AI one.
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const chooser = (page, mode) => page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0)
const choose = (page, mode, buffer = pixel) => chooser(page, mode).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer })
const cards = (page) => page.locator('.menu-result').evaluateAll((els) => els.map((el) => ({
  name: el.querySelector('.menu-line').innerText.replace(/^top pick\s*/i, ''),
  match: el.querySelector('.menu-score .visually-hidden')?.textContent ?? null,
  top: el.querySelectorAll('.best-pick').length > 0,
  owned: /In your cellar/.test(el.querySelector('.menu-save-btn')?.innerText ?? ''),
  unknown: el.innerText.includes('Not enough to match this one'),
})))
const card = (page, name) => page.locator('.menu-result', { hasText: name })
/** The buttons, and "In your cellar" on one, are in the part of a wine that a tap opens (#1017). */
const openAll = (page) => page.evaluate(() => document.querySelectorAll('.menu-open[aria-expanded=false]').forEach((button) => button.click()))
/** The last wine with its buttons showing: the most there is to reach at the end of the page. */
const openLast = (page) => page.locator('.menu-open[aria-expanded=false]').last().evaluate((button) => button.click())
const offer = (page) => page.locator('.floating-offer')
const said = (page) => page.locator('.menu-scan > [role=status]').innerText()
const names = (list) => list.map((c) => c.name)
/** As WebKit: the browser doesn't hold the page still when something is added above. */
const noAnchoring = (page) => page.addStyleTag({ content: '* { overflow-anchor: none !important }' })
/** Where everything is, unrounded: the page's own scroll, the header, the list's scroll and each card. */
const where = (page) => page.evaluate(() => ({
  page: [scrollX, scrollY, document.body.scrollTop, document.querySelector('.app').scrollTop],
  header: document.querySelector('.header').getBoundingClientRect().top,
  list: document.querySelector('.content').scrollTop,
  cards: [...document.querySelectorAll('.menu-result')].map((el) => el.getBoundingClientRect().top),
}))
/** The page itself never scrolls: the header is at the top and the app fills the screen. */
async function headerInPlace(page, when) {
  const now = await page.evaluate(() => {
    const app = document.querySelector('.app').getBoundingClientRect()
    return { scrolled: scrollY + document.body.scrollTop, header: document.querySelector('.header').getBoundingClientRect().top, app: [app.top, innerHeight - app.bottom], taller: document.documentElement.scrollHeight - innerHeight }
  })
  assert.deepEqual(now, { scrolled: 0, header: 0, app: [0, 0], taller: 0 }, `the page scrolled ${when}`)
}
/** The offer can be seen whole and tapped, and is clear of what is at the bottom of the screen. */
async function offerInReach(page) {
  const found = await page.evaluate((nativeBar) => {
    const box = document.querySelector('.floating-offer > .toast').getBoundingClientRect()
    const button = document.querySelector('.floating-offer button').getBoundingClientRect()
    const dock = document.querySelector('.tabs-dock')?.getBoundingClientRect()
    const ad = document.querySelector('#fake-ad')?.getBoundingClientRect()
    const limits = [document.documentElement.classList.contains('native-ios-tab-bar') ? innerHeight - nativeBar : dock.top, ad?.top ?? innerHeight]
    const points = [[0.05, 0.5], [0.5, 0.05], [0.5, 0.5], [0.5, 0.95], [0.95, 0.5]].map(([x, y]) => [button.left + button.width * x, button.top + button.height * y])
    return {
      gap: Math.min(...limits) - box.bottom, sides: Math.min(box.left, innerWidth - box.right), top: box.top, height: box.height,
      button: [button.width, button.height], hit: points.every(([x, y]) => document.elementFromPoint(x, y)?.closest('.floating-offer button')),
    }
  }, TAB_BAR_PX)
  assert.ok(found.gap >= 4 && found.gap <= 40, `the offer is ${found.gap}px above the bar or ad`)
  assert.ok(found.sides >= 8 && found.top > 100, `the offer is off to a side or too high: ${JSON.stringify(found)}`)
  assert.ok(found.button.every((px) => px >= 44), `the button is ${found.button}`)
  assert.ok(found.hit, 'something covers the button')
}
/** At the end of the page, everything after and on the last card is above the offer. */
async function lastCardInReach(page) {
  const before = await where(page)
  await page.locator('.content').evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }))
  await page.waitForTimeout(100)
  const covered = await page.evaluate(() => {
    const top = Math.min(...[...document.querySelectorAll('.floating-offer > .toast, .offline-banner')].map((el) => el.getBoundingClientRect().top))
    const buttons = [...[...document.querySelectorAll('.menu-result')].at(-1).querySelectorAll('button, a'), ...document.querySelectorAll('.shelf-more button')]
    return buttons.filter((el) => el.getBoundingClientRect().height && el.getBoundingClientRect().bottom > top).map((el) => el.innerText)
  })
  assert.deepEqual(covered, [], 'under the offer at the end of the list')
  await page.locator('.content').evaluate((el, top) => el.scrollTo({ top, behavior: 'instant' }), before.list)
}

/** The cellar comes: the offer appears, and everything stays as it was, where it was. */
async function offeredWithoutMoving(page, cellar) {
  await page.waitForTimeout(600)
  const before = [await cards(page), await where(page)]
  cellar.open()
  await offer(page).waitFor()
  assert.deepEqual(await where(page), before[1], 'something moved as the offer appeared')
  await page.waitForTimeout(800)
  assert.deepEqual(await cards(page), before[0], 'the list moved by itself')
  assert.deepEqual(await where(page), before[1], 'something moved')
  await headerInPlace(page, 'with the offer')
  await offerInReach(page)
  assert.match(await offer(page).innerText(), /^Your cellar has loaded\. The ranking may change\.\s+Update list$/)
  assert.equal(await said(page), 'Your cellar has loaded. The ranking may change. You can update the list.')
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.floating-offer') ?? null), null, 'focus was taken')
  return before[0]
}

async function update(page) {
  // A tap in the first moments could be meant for the card underneath, and does nothing.
  await page.waitForTimeout(800)
  await offer(page).getByRole('button', { name: 'Update list' }).tap()
  await offer(page).waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'menu-results-title', 'focus')
  const after = await cards(page)
  assert.equal(await said(page), `List updated. ${after[0].name} is now first.`)
  const top = await page.locator('.menu-results-header').evaluate((el) => el.getBoundingClientRect().top)
  assert.ok(top >= 0 && top < 100, `the new list starts at ${top}`)
  await headerInPlace(page, 'after the update')
  return after
}
const gate = () => {
  let open
  const wait = new Promise((resolve) => { open = resolve })
  return { open: () => open(), wait }
}
async function until(what, check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`never happened: ${what}`)
}

let failed = 0
/**
 * Opens the app, then starts it again with the cellar held until `cellar.open()`.
 * `copy` is what the phone already has of it; without one the phone has nothing.
 */
async function run(name, { rows: late = CELLAR, copy = null, quiz = QUIZ, scans, ...options }, walk) {
  if (process.env.ONLY && !process.env.ONLY.split(',').some((start) => name.startsWith(start))) return
  let page
  const cellar = gate()
  const seen = { holding: false, scans: 0 }
  try {
    page = await openApp({
      account: 'pro', ...options,
      routes: {
        'GET /rest/v1/wines': () => {
          if (!seen.holding) return { status: 200, body: copy ?? [] }
          return cellar.wait.then(() => ({ status: 200, body: late }))
        },
        'GET /rest/v1/profiles': (request) => (request.url.searchParams.get('select') === 'taste_prior' ? { status: 200, body: { taste_prior: quiz } } : undefined),
        'POST /functions/v1/scan-menu': () => scans(seen.scans++),
        ...options.routes,
      },
    })
    // A first visit leaves an empty copy on the phone, which isn't what a late cellar meets.
    if (!copy) await page.evaluate(() => Object.keys(localStorage).filter((k) => /cellar/i.test(k)).forEach((k) => localStorage.removeItem(k)))
    seen.holding = true
    await page.reload()
    await page.locator(options.tabBar ? '#harness-tab-bar' : '.tabs-dock').getByRole('button', { name: 'Add' }).click()
    await walk(page, { cellar, seen, shot: (step) => page.screenshot({ path: join(out, `${name}-${step}.png`) }) })
    console.log(`ok   ${name}`)
  } catch (error) {
    failed++
    await page?.screenshot({ path: join(out, `${name}-FAILED.png`) }).catch(() => {})
    console.log(`FAIL ${name}\n     ${error.message}`)
  } finally {
    await page?.close()
  }
}
const answers = (...lists) => (n) => ({ status: 200, body: { wines: lists[n] ?? lists.at(-1), remaining: 40 } })

/** What a scan made once the cellar is here says: the reference every late list must equal. */
async function asScannedNow(page, mode) {
  await choose(page, mode)
  await page.locator('.scan-pour-overlay').waitFor({ state: 'detached' }).catch(() => {})
  await page.waitForTimeout(500)
  await openAll(page)
  return cards(page)
}

for (const size of ['375x667', '430x932']) {
  for (const theme of ['red', 'white']) {
    await run(`after-${size}-${theme}`, { size, theme, scans: answers(MENU) }, async (page, { cellar, seen, shot }) => {
      await choose(page, 'menu')
      await page.locator('.menu-score').first().waitFor()
      await openAll(page)
      const first = await cards(page)
      const rated = first.find((c) => /Grande/.test(c.name))
      assert.ok(rated.unknown && !rated.match, 'the case needs a ranked list with this wine unknown')
      await card(page, 'Pinot Noir').locator('.menu-taste-toggle').click()
      await card(page, 'Pinot Noir').getByRole('button', { name: 'Save to try' }).click()
      await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).waitFor()
      await page.locator('.menu-results-header').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await shot('1-before')
      const before = await offeredWithoutMoving(page, cellar)
      await shot('2-offer')
      const after = await update(page)
      assert.match(after[0].name, /Grande Selection/)
      assert.deepEqual([after[0].match, after[0].top, after[0].owned, after[0].unknown], ['90% match', true, true, false])
      assert.notDeepEqual(names(after), names(before))
      assert.equal(await card(page, 'Pinot Noir').locator('.menu-taste-toggle').getAttribute('aria-expanded'), 'true')
      assert.equal(await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).count(), 1)
      assert.equal(await page.locator('.menu-taste.open').count(), 1)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sideways scroll')
      assert.equal(await page.getByRole('dialog').count(), 0, 'a sheet opened')
      assert.equal(seen.scans, 1, 'scored again without another scan')
      await shot('3-updated')
      assert.deepEqual(await asScannedNow(page, 'menu'), after, 'a scan made now says something else')
    })
  }
}

// The UX review's wrong save: large text, a finger over one wine's button as the cellar comes.
const LONG = [...MENU, wine('Second Row Merlot', '$30')]
for (const [name, theme, webkit] of [['tap-375-150-red', 'red', false], ['tap-375-150-white', 'white', true]]) {
  await run(name, { theme, textScale: 150, scans: answers(LONG) }, async (page, { cellar, shot }) => {
    if (webkit) await noAnchoring(page)
    await choose(page, 'menu')
    await page.locator('.menu-score').first().waitFor()
    await openAll(page)
    const save = card(page, 'Second Row Merlot').getByRole('button', { name: 'Save to try' })
    await save.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)
    const box = await save.boundingBox()
    await shot('1-before')
    await offeredWithoutMoving(page, cellar)
    await shot('2-cellar-came')
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/rest\/v1\/wines/.test(r.url()))
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    assert.match((await sent).postData(), /Second Row Merlot/, 'another wine was saved')
    await update(page)
    assert.equal(await card(page, 'Second Row Merlot').getByRole('button', { name: 'Saved to try' }).count(), 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sideways scroll')
  })
}

// The app header at every text size: after a scan, with the offer, after the update and at the end; then a failed scan.
for (const size of ['375x667', '430x932']) {
  for (const textScale of [100, 112.5, 125, 150]) {
    const theme = textScale === 125 ? 'white' : 'red'
    for (const account of ['pro', 'guest']) {
      await run(`header-results-${account}-${size}-${textScale}`, { account, size, theme, textScale, scans: answers(LIST) }, async (page, { cellar, shot }) => {
        await headerInPlace(page, 'before a scan')
        await choose(page, 'menu')
        await page.locator('.menu-result').first().waitFor()
        await openLast(page)
        await page.waitForTimeout(500)
        await headerInPlace(page, 'after a scan')
        await offeredWithoutMoving(page, cellar)
        await shot('offer')
        await lastCardInReach(page)
        await headerInPlace(page, 'at the end of the list')
        await update(page)
      })
    }
    await run(`header-failed-${size}-${textScale}`, { account: 'free', size, theme, textScale, scans: answers([]) }, async (page, { cellar, shot }) => {
      await choose(page, 'menu')
      await page.locator('.scan-failed, .scan-failed-card').first().waitFor()
      await page.waitForTimeout(500)
      await headerInPlace(page, 'after a failed scan')
      cellar.open()
      await page.waitForTimeout(600)
      await headerInPlace(page, 'after a failed scan, once the cellar loads')
      assert.equal(await offer(page).count(), 0)
      await shot('after')
    })
  }
}

// Wherever the person has scrolled in a long list, with the browser's scroll anchoring and without (as WebKit).
const scrollTo = async (page, place) => {
  await page.locator('.content').evaluate((el, at) => {
    const list = el.querySelector('.menu-results-header').getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
    el.scrollTo({ top: { top: list, middle: (list + el.scrollHeight - el.clientHeight) / 2 + 0.5, end: el.scrollHeight }[at], behavior: 'instant' })
  }, place)
  await page.waitForTimeout(200)
}
for (const [size, theme, textScale, tabBar] of [['375x667', 'red', 100, null], ['430x932', 'white', 100, null], ['375x667', 'white', 150, 'ios'], ['430x932', 'red', 100, 'ios']]) {
  for (const place of ['top', 'middle', 'end']) {
    for (const anchoring of ['on', 'off']) {
      const name = `long-${size}-${textScale}${tabBar ? '-ios' : ''}-${place}-anchoring-${anchoring}`
      await run(name, { size, theme, textScale, tabBar, scans: answers(LIST) }, async (page, { cellar, shot }) => {
        if (anchoring === 'off') await noAnchoring(page)
        await choose(page, 'menu')
        await page.locator('.menu-score').first().waitFor()
        await openLast(page)
        await page.waitForTimeout(400)
        await scrollTo(page, place)
        await offeredWithoutMoving(page, cellar)
        if (anchoring === 'off') await shot('offer')
        await lastCardInReach(page)
        assert.match((await update(page))[0].name, /Grande Selection/)
      })
      if (tabBar) continue
      // The phone's copy brings the offer; the account then has nothing that would change the list, so it goes by itself.
      await run(`goes-${size}-${place}-anchoring-${anchoring}`, { size, theme, rows: [], copy: CELLAR, scans: answers(LIST) }, async (page, { cellar }) => {
        if (anchoring === 'off') await noAnchoring(page)
        await choose(page, 'menu')
        await offer(page).waitFor()
        await page.waitForTimeout(400)
        await scrollTo(page, place)
        const before = await where(page)
        cellar.open()
        await offer(page).waitFor({ state: 'detached' })
        await page.waitForTimeout(500)
        assert.deepEqual(await where(page), before, 'something moved as the offer went')
      })
    }
  }
}

// A finger already down, or just landing, where the button appears: it acts on what was there, never on the offer.
for (const [size, theme, tabBar] of [['375x667', 'red', null], ['430x932', 'white', 'ios']]) {
  await run(`press-${size}`, { size, theme, tabBar, scans: answers(LIST) }, async (page, { cellar }) => {
    await choose(page, 'menu')
    await page.locator('.menu-score').first().waitFor()
    await page.waitForTimeout(400)
    const touch = await page.context().newCDPSession(page)
    const finger = (type, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
    // Where the button will be: at the right, above the bar.
    const spot = await page.evaluate((bar) => ({ x: innerWidth - 60, y: (bar || document.querySelector('.tabs-dock').getBoundingClientRect().top) - 45 }), tabBar ? Number(size.split('x')[1]) - TAB_BAR_PX : 0)
    const before = await cards(page)
    await page.evaluate(() => {
      window.clicks = []
      window.addEventListener('click', (e) => window.clicks.push(e.target.closest('.floating-offer') ? 'offer' : 'page'), true)
    })
    await finger('touchStart', spot)
    cellar.open()
    await offer(page).waitFor()
    await page.waitForTimeout(300)
    await finger('touchEnd')
    const button = await offer(page).getByRole('button').boundingBox()
    assert.ok(spot.x > button.x && spot.x < button.x + button.width && spot.y > button.y && spot.y < button.y + button.height, 'the finger must be where the button appears')
    await page.waitForTimeout(150)
    // A second tap that lands at once.
    await finger('touchStart', spot)
    await finger('touchEnd')
    await page.waitForTimeout(100)
    assert.ok(!(await page.evaluate(() => window.clicks)).includes('offer'), 'an early tap reached the offer')
    // One that could be meant for either is caught, and does nothing.
    await page.locator('.floating-offer.is-solid').waitFor()
    await finger('touchStart', spot)
    await finger('touchEnd')
    await page.waitForTimeout(700)
    assert.equal(await page.getByRole('dialog').count(), 0, 'a sheet opened')
    assert.deepEqual(await cards(page), before, 'a tap already on its way updated the list')
    assert.equal(await offer(page).count(), 1)
    await update(page)
    assert.notDeepEqual(await cards(page), before)
  })
}
// By keyboard it works at once.
await run('keyboard', { scans: answers(MENU) }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  cellar.open()
  await offer(page).waitFor()
  await offer(page).getByRole('button').focus()
  await page.keyboard.press('Enter')
  await until('the list is updated', async () => (await cards(page))[0].match === '90% match')
})

// The ad banner is drawn by the phone: what bannerAds.ts sets on <html>, and a box where the ad would be.
for (const [size, theme, textScale, tabBar] of [['375x667', 'white', 100, null], ['375x667', 'red', 150, null], ['430x932', 'red', 100, 'ios'], ['375x667', 'red', 150, 'ios']]) {
  await run(`ad-${size}-${textScale}${tabBar ? '-ios' : ''}`, { size, theme, textScale, tabBar, scans: answers(LIST) }, async (page, { cellar, shot }) => {
    const ad = (height) => page.evaluate(([px, bar]) => {
      const root = document.documentElement
      const dock = document.querySelector('.tabs-dock')?.getBoundingClientRect().top
      const margin = bar ? 55 : Math.round(innerHeight - dock + 8)
      root.classList.add('show-banner-ad')
      root.style.setProperty('--banner-ad-height', `${px}px`)
      root.style.setProperty('--banner-native-margin', `${margin}px`)
      root.style.setProperty('--banner-content-pad', `${px + margin + 20}px`)
      const box = document.querySelector('#fake-ad') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'fake-ad', textContent: 'Ad' }))
      box.style.cssText = `position:fixed;left:0;right:0;height:${px}px;bottom:${bar + margin}px;background:#888;color:#000;z-index:2147483000`
    }, [height, tabBar ? TAB_BAR_PX : 0])
    await ad(60)
    await choose(page, 'menu')
    await page.locator('.menu-score').first().waitFor()
    await openLast(page)
    await page.waitForTimeout(400)
    await offeredWithoutMoving(page, cellar)
    await shot('offer')
    await lastCardInReach(page)
    // A taller ad arrives.
    await ad(90)
    await page.waitForTimeout(200)
    await offerInReach(page)
    await lastCardInReach(page)
    await update(page)
  })
}

// Offline with the phone's copy: the pill and a toast stand above the offer, which stays where it was.
for (const [size, theme, textScale, tabBar] of [['375x667', 'red', 100, null], ['375x667', 'white', 150, 'ios']]) {
  await run(`offline-${size}-${textScale}`, { size, theme, textScale, tabBar, copy: CELLAR, scans: answers(LIST) }, async (page, { shot }) => {
    await choose(page, 'menu')
    await offer(page).waitFor()
    await openLast(page)
    await page.waitForTimeout(800)
    const box = () => page.locator('.floating-offer > .toast').boundingBox()
    const before = await box()
    await page.context().setOffline(true)
    await page.locator('.offline-banner').waitFor()
    await page.waitForTimeout(300)
    assert.deepEqual(await box(), before, 'the offer moved')
    await offerInReach(page)
    const pill = await page.locator('.offline-banner').boundingBox()
    assert.ok(pill.y + pill.height <= before.y - 4, 'the pill covers the offer')
    await lastCardInReach(page)
    // Nothing on these results shows a toast offline, so one is put where they go.
    await page.locator('.toast-region').evaluate((el) => { el.innerHTML = '<div class="toast"><span>A toast</span><button class="toast-dismiss">OK</button></div>' })
    const toast = await page.locator('.toast-region .toast').boundingBox()
    assert.ok(toast.y + toast.height <= pill.y - 4, 'the toast covers the pill')
    await shot('stack')
  })
}

// With nothing to rank by before it, the list waits for the tap as well.
await run('unranked', { quiz: null, scans: answers(MENU) }, async (page, { cellar, shot }) => {
  await choose(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  assert.equal(await page.locator('.menu-score').count(), 0)
  await offeredWithoutMoving(page, cellar)
  await shot('offer')
  await update(page)
  assert.ok(await page.locator('.menu-score').count() > 0)
})

// The phone's copy, then the account: each can offer, neither moves the list.
await run('copy-then-account', { copy: [CELLAR[1]], scans: answers(MENU) }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  // The copy comes after 3 seconds. It changes these cards, so it is offered.
  await offer(page).waitFor()
  await update(page)
  await offeredWithoutMoving(page, cellar)
  await update(page)
  await openAll(page)
  const after = await cards(page)
  assert.equal(after[0].match, '90% match')
  assert.deepEqual(await asScannedNow(page, 'menu'), after)
})

const during = gate()
await run('during-menu', { scans: async (n) => {
    if (n === 0) await during.wait
    return answers(MENU)(n)
  } }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.waitForTimeout(300)
  cellar.open()
  await page.waitForTimeout(1000)
  during.open()
  await page.locator('.menu-score').first().waitFor()
  await openAll(page)
  const after = await cards(page)
  assert.equal(after[0].match, '90% match')
  assert.equal(await offer(page).count(), 0)
  assert.deepEqual(await asScannedNow(page, 'menu'), after)
})

async function addPhoto(page) {
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add another photo' }).click()
  await (await picker).setFiles({ name: 'shelf.png', mimeType: 'image/png', buffer: pixel })
}
for (const when of ['during', 'after']) {
  const second = gate()
  await run(`shelf-added-${when}`, { scans: async (n) => {
      if (n === 1) await second.wait
      return answers(SHELF, MORE, SHELF, MORE)(n)
    } }, async (page, { cellar, shot }) => {
    await choose(page, 'shelf')
    await page.locator('.menu-score').first().waitFor()
    await addPhoto(page)
    await page.waitForTimeout(300)
    if (when === 'during') cellar.open()
    await page.waitForTimeout(700)
    second.open()
    await until('both photos are listed', async () => (await cards(page)).length === 4)
    if (when === 'after') {
      await offeredWithoutMoving(page, cellar)
      await update(page)
    }
    await until('the card is scored', async () => (await cards(page))[0].match === '90% match')
    assert.equal(await offer(page).count(), 0)
    const after = await cards(page)
    await shot('after')
    await choose(page, 'shelf')
    await until('a new shelf', async () => (await cards(page)).length === 2)
    await addPhoto(page)
    await until('both photos again', async () => (await cards(page)).length === 4)
    assert.deepEqual(after, await cards(page), 'the same photos scanned now say something else')
  })
}

// The basic scan, on a printed list, by a free account with no AI scans left.
await run('during-basic', { account: 'free', scans: answers(MENU) }, async (page, { cellar, seen }) => {
  const paper = await page.context().newPage()
  await paper.setContent(`<body style="font:34px Georgia;background:#fff;padding:40px;width:900px">${MENU.map((w) => `<p>${w.vintage} ${w.name} ${w.price.slice(1)}</p>`).join('')}`)
  const buffer = await paper.screenshot()
  await paper.close()
  // The frame says it is reading in the mode the photo is for.
  await page.locator('.finder-modes').getByText('Menu', { exact: true }).click()
  await choose(page, 'menu', buffer)
  await page.getByText('Reading menu…').waitFor()
  cellar.open()
  await page.locator('.menu-result').first().waitFor({ timeout: 90_000 })
  const after = await cards(page)
  assert.match(after[0].name, /Grande Selection/)
  assert.equal(after[0].match, '90% match')
  assert.equal(await offer(page).count(), 0)
  assert.equal(seen.scans, 0)
})

// A cellar that changes nothing: no offer, the page doesn't move and nothing on it resets.
await run('nothing-changes', { rows: [], scans: answers(MENU) }, async (page, { cellar, shot }) => {
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  await openAll(page)
  await card(page, 'Pinot Noir').locator('.menu-taste-toggle').click()
  await page.waitForTimeout(500)
  await card(page, 'House Pour').evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await page.locator('.menu-result').evaluateAll((els) => els.forEach((el) => { el.dataset.same = '1' }))
  const place = () => page.locator('.menu-result').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  const before = [await place(), await cards(page)]
  cellar.open()
  await page.waitForTimeout(1500)
  assert.deepEqual([await place(), await cards(page)], before)
  assert.equal(await offer(page).count(), 0)
  assert.equal(await said(page), '')
  assert.equal(await page.locator('.menu-result[data-same]').count(), MENU.length, 'the cards were made again')
  assert.equal(await page.locator('.menu-taste.open').count(), 1)
  await shot('after')
})

// After the update a save leaves the list alone, also once it reaches the account.
// (Adding to the cellar opens the Cellar tab: scripts/harness/checks/menu-results-kept.mjs.)
await run('own-save', { scans: answers(MENU) }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  await offeredWithoutMoving(page, cellar)
  await update(page)
  await openAll(page)
  const before = await cards(page)
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && /\/rest\/v1\/wines/.test(r.url()))
  await card(page, 'Pinot Noir').getByRole('button', { name: 'Save to try' }).click()
  await saved
  await page.waitForTimeout(1000)
  assert.deepEqual(await cards(page), before)
  assert.equal(await offer(page).count(), 0)
  assert.equal(await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).count(), 1)
})

// A guest scans, then signs in to another account: the first results are never seen there.
const second = (request) => Buffer.from((request.headers.authorization ?? '').split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID)
const later = gate()
await run('account-switch', {
  account: 'guest', emailAccount: 'pro', phone: 'ios', scans: answers(MENU),
  routes: {
    // The second account's cellar is held too, so nothing but the switch can clear the list.
    'GET /rest/v1/wines': (request) => (second(request) ? later.wait.then(() => undefined) : { status: 200, body: CELLAR }),
    'GET /rest/v1/profiles': (request) => (!second(request) && request.url.searchParams.get('select') === 'taste_prior' ? { status: 200, body: { taste_prior: QUIZ } } : undefined),
  },
}, async (page, { shot }) => {
  const settle = () => page.waitForTimeout(600)
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  assert.equal((await cards(page))[0].match, '90% match')
  await openAll(page)
  await page.getByRole('button', { name: 'Save · Pro' }).first().click()
  await page.getByRole('button', { name: 'Save your account to continue' }).click()
  await page.getByRole('dialog', { name: 'Save your account' }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await settle()
  await finishSignIn(page, { error: 'Identity is already linked to another user' })
  await page.getByRole('button', { name: 'Sign in with Google', exact: true }).click()
  await settle()
  await finishSignIn(page)
  await page.getByRole('dialog', { name: 'Save your account' }).waitFor({ state: 'detached', timeout: 15_000 })
  await page.waitForTimeout(1500)
  const user = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /auth-token$/.test(k)).map(([, v]) => JSON.parse(v).user?.id)[0])
  assert.equal(user, SECOND_USER_ID, 'the second account is signed in')
  assert.equal(await page.locator('.menu-result').count(), 0, 'the first account’s results are still here')
  later.open()
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.menu-result, .floating-offer').count(), 0)
  await shot('after')
})

console.log(failed ? `${failed} walks failed` : `All walks passed. Screenshots: ${out}`)
process.exitCode = failed ? 1 : 0
