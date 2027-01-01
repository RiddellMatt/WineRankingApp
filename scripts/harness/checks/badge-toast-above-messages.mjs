import assert from 'node:assert/strict'
import { createBackend, withRows } from '../backend.mjs'
import { showToast } from '../index.mjs'
import { later, tab, withApp } from '../check-helpers.mjs'

export const name = 'toasts: a badge or journey toast stands clear of the message and the offline pill, at every size (#800)'

/** The guest's wines, changed: one wine short of a badge or a journey. */
const guestWines = (change) => {
  const backend = createBackend({ account: 'guest' })
  return {
    'GET /rest/v1/wines': async (request) => {
      const answer = await backend.handle(request)
      return withRows(answer, change(answer.body))
    },
  }
}
/** Two on Want to try: the third earns Curator. */
const nearCurator = guestWines((rows) => rows.flatMap((row) => (row.status === 'wishlist' ? [row, { ...row, id: row.id.replace(/.$/, '9'), name: 'Second Wish' }] : [row])))
/** Two tried from Piedmont and one to try: marking it tried ends Piedmont Pass and earns Pathfinder. */
const nearJourney = guestWines((rows) => rows.map((row) => (row.name.startsWith('Long Meadow') ? row : { ...row, region: 'Piedmont, Italy' })))

/** Looks at every frame from now on, and notes each badge toast and the worst it met. */
const watch = (page, entranceMs = 0) => page.evaluate((entrance) => {
  const seen = new Map()
  window.badgeWatch = { faults: [], lives: [] }
  const box = (el) => el.getBoundingClientRect()
  const look = () => {
    const now = performance.now()
    const toasts = [...document.querySelectorAll('.badge-toast:not(.is-leaving)')]
    for (const toast of toasts) {
      if (!seen.has(toast)) {
        seen.set(toast, { title: toast.querySelector('.badge-toast-title').textContent, from: now, to: now })
        window.badgeWatch.lives.push(seen.get(toast))
      }
      const life = seen.get(toast)
      life.to = now
      if (now - life.from < entrance) continue
      const { top, bottom } = box(toast)
      if (top < 0 || bottom > innerHeight) window.badgeWatch.faults.push(`${life.title} off the screen: ${top} to ${bottom}`)
      // Over a form or a wine's sheet it isn't raised (#843). The toast can arrive as the saved form is closing.
      if (document.querySelector('.wine-form-modal, .wine-detail-sheet')) continue
      for (const other of document.querySelectorAll('.toast-region .toast, .offline-banner')) {
        const its = box(other)
        if (top < its.bottom && bottom > its.top) window.badgeWatch.faults.push(`${life.title} (${top} to ${bottom}) meets ${other.className} (${its.top} to ${its.bottom})`)
      }
    }
    requestAnimationFrame(look)
  }
  look()
}, entranceMs)
const watched = (page) => page.evaluate(() => window.badgeWatch)
const noFaults = async (page, where) => assert.deepEqual([...new Set((await watched(page)).faults)].slice(0, 3), [], where)

const boxes = (page) => page.evaluate(() => Object.fromEntries(
  Object.entries({ badges: '.badge-toast', message: '.toast-region .toast', pill: '.offline-banner' })
    .map(([key, query]) => [key, [...document.querySelectorAll(query)].map((el) => {
      const { top, bottom } = el.getBoundingClientRect()
      return { top, bottom }
    })]),
))
/** From the bottom of the screen to the badge toasts: where they rest with nothing under them, as before #800. */
const restingGap = (page) => page.evaluate(() => {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;height:0;bottom:calc(var(--tab-bar-height) + var(--safe-bottom) + 0.85rem)'
  document.body.append(probe)
  const gap = innerHeight - probe.getBoundingClientRect().bottom
  probe.remove()
  return gap
})
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a}, wanted ${b}`)
const badgeGap = (page) => page.evaluate(() => innerHeight - document.querySelector('.badge-toast-stack').getBoundingClientRect().bottom)
const until = (page, query, state = 'visible') => page.locator(query).first().waitFor({ state })
const hold = (page) => page.evaluate(() => (window.harnessHoldToasts = true))

async function saveWish(page) {
  await tab(page, 'Add')
  await page.getByRole('button', { name: 'Want to try', exact: true }).click()
  // A message kept up by the harness can lie over it.
  await press(page.getByRole('button', { name: 'Type it in' }))
  await page.getByPlaceholder('e.g. Barolo Riserva').fill('Third Wish')
  await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
  await page.locator('.wine-form-submit').click()
  await until(page, '.badge-toast')
  await until(page, '.wine-form-modal', 'detached')
}
async function endJourney(page) {
  // Pressed from the page: at large text the held message or the stand-in tab bar can be over them.
  const press = (locator) => locator.evaluate((button) => button.click())
  await press(page.locator('.cellar-segment-btn').nth(1))
  await press(page.getByRole('button', { name: 'Mark as tried' }).first())
  await press(page.locator('.wine-form-submit'))
  await press(page.locator('.rank-reveal-done'))
  await until(page, '.journey-toast')
}
/** Topmost where a finger would land, so a tap reaches it. */
const tapped = (page, query) => page.locator(query).first().click({ timeout: 3000 })

/** 1, 6: the reported case, with the toasts' own times. */
async function offlineWish(size, theme, motion = false) {
  const where = `${size} ${theme}${motion ? ' with motion' : ''}`
  await withApp({ account: 'guest', size, theme, tabBar: 'ios', routes: nearCurator }, async (page) => {
    if (motion) await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForLoadState('networkidle')
    await page.context().setOffline(true)
    await until(page, '.offline-banner')
    await watch(page, motion ? 500 : 0)
    await saveWish(page)
    await until(page, '.toast-region .toast')
    assert.equal((await boxes(page)).pill.length, 1, `${where}: the pill shows with the message`)
    await until(page, '.badge-toast', 'detached')
    await later(300)
    await noFaults(page, where)
    const { lives } = await watched(page)
    assert.deepEqual(lives.map(({ title }) => title), ['Curator unlocked'], `${where}: shown once`)
    assert.ok(lives[0].to - lives[0].from > 4000, `${where}: gone after ${lives[0].to - lives[0].from} ms`)
  })
}

/** 3, 5, 6, 7: what is under it goes, one at a time, and it comes down to its usual place. */
const comesDown = () => withApp({ account: 'guest', tabBar: 'ios', routes: nearCurator }, async (page) => {
  await page.waitForLoadState('networkidle')
  await page.context().setOffline(true)
  await hold(page)
  await watch(page)
  await saveWish(page)
  await until(page, '.toast-region .toast')
  const start = await boxes(page)
  near(start.message[0].top - start.badges[0].bottom, 8, 'above the message')
  await tapped(page, '.toast-region .toast-dismiss')
  await until(page, '.toast-region .toast', 'detached')
  const alone = await boxes(page)
  near(alone.pill[0].top - alone.badges[0].bottom, 8, 'above the pill')
  await page.context().setOffline(false)
  await until(page, '.offline-banner', 'detached')
  // Reconnecting says nothing over it.
  near(await badgeGap(page), await restingGap(page), 'the usual place')
  // An offer that waits raises it, as before.
  await page.evaluate(() => document.documentElement.style.setProperty('--floating-offer-top', '300px'))
  near(await badgeGap(page), 300, 'above the offer')
  await page.evaluate(() => document.documentElement.style.removeProperty('--floating-offer-top'))
  await noFaults(page, 'coming down')
  assert.equal((await watched(page)).lives.length, 1, 'the same toast all along')
  await tapped(page, '.badge-toast')
  await until(page, '.badge-toast', 'detached')
})

/** 2: online, over a message that was there first, and one that comes later. */
const online = (earn, routes, toast) => withApp({ account: 'guest', tabBar: 'ios', routes }, async (page) => {
  await page.waitForLoadState('networkidle')
  await showToast(page)
  await watch(page)
  await earn(page)
  const { badges, message } = await boxes(page)
  near(message[0].top - badges.at(-1).bottom, 8, `${toast} above the message`)
  await tapped(page, '.toast-region .toast-dismiss')
  await until(page, '.toast-region .toast', 'detached')
  near(await badgeGap(page), await restingGap(page), `${toast}: the usual place`)
  await tab(page, 'Cellar')
  await page.locator('.cellar-segment-btn').nth(0).evaluate((button) => button.click())
  await showToast(page)
  near((await boxes(page)).message[0].top - (await boxes(page)).badges.at(-1).bottom, 8, `${toast} above a later message`)
  await noFaults(page, `online, ${toast}`)
})

/** 4: the most there can be, at the largest text, with an iPhone SE's status bar and tab bar. */
const crowded = () => withApp({ account: 'guest', textScale: 150, tabBar: 'ios', routes: nearJourney }, async (page) => {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-top', '20px')
    document.documentElement.style.setProperty('--safe-bottom', '49px')
  })
  await showToast(page)
  // Another of the app's messages, long enough for two lines.
  await page.locator('.toast-region .toast > span').evaluate((el) => (el.textContent = 'Account saved. Your cellar is safe.'))
  await watch(page)
  await endJourney(page)
  // The pill comes last, and lifts the message and the toasts with it.
  await page.context().setOffline(true)
  await until(page, '.offline-banner')
  await later(200)
  const { badges, message, pill } = await boxes(page)
  assert.equal(badges.length, 2, 'two badge toasts')
  const lines = await page.locator('.toast-region .toast > span').evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
  })
  assert.equal(lines, 2, 'a two-line message')
  const order = [{ bottom: 20 }, ...badges, message[0], pill[0], { top: 667 - 49 }]
  await noFaults(page, 'crowded')
  order.slice(1).forEach((box, i) => assert.ok(box.top >= order[i].bottom, `${i}: ${JSON.stringify(order)}`))
})

/** On a phone that had no wines, so that the first one saved is its first. */
const noWines = guestWines(() => [])
const SE = (page) => page.evaluate(() => {
  document.documentElement.style.setProperty('--safe-top', '20px')
  document.documentElement.style.setProperty('--safe-bottom', '49px')
})
const press = (locator) => locator.evaluate((button) => button.click())
const shot = async (page, what) => {
  if (!process.env.HARNESS_SHOTS) return
  await later(400)
  await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/843-${what.replaceAll(/[^\w%]+/g, '-')}.png` })
}

/** With a form or sheet open: the toasts are where `main` has them and off `clear`. */
async function heldDown(page, clear, where) {
  await later(400)
  await shot(page, where)
  assert.ok((await page.locator('.badge-toast').count()) > 0, `${where}: a toast shows`)
  near(await badgeGap(page), await restingGap(page), `${where}: not raised`)
  for (const [what, field] of Object.entries(clear)) {
    const box = await field.boundingBox()
    for (const toast of (await boxes(page)).badges) {
      assert.ok(toast.top >= box.y + box.height || toast.bottom <= box.y, `${where}: ${what} (${box.y} to ${box.y + box.height}) under a toast (${toast.top} to ${toast.bottom})`)
    }
  }
}
/** With neither open: above the message, as before. */
async function raised(page, where) {
  await shot(page, `${where} closed`)
  assert.ok((await badgeGap(page)) > (await restingGap(page)) + 1, `${where}: raised again`)
  const { badges, message } = await boxes(page)
  const ceiling = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0)
  const gap = message[0].top - badges.at(-1).bottom
  // Two toasts and a four-line message don't all fit on a small phone: they stop at the status bar (#845).
  // The lift is worked out from whole pixels, so at large text the gap can be a pixel or so over 8.
  if (badges[0].top - ceiling >= 1) assert.ok(gap > 7 && gap < 10, `${where}: ${gap} above the message`)
}
/** The app without signal, its messages and toasts kept up. */
const offlineApp = (options, run) => withApp({ account: 'guest', tabBar: 'ios', ...options }, async (page) => {
  await page.waitForLoadState('networkidle')
  await page.context().setOffline(true)
  await until(page, '.offline-banner')
  await hold(page)
  await run(page)
})

/** #843: "Type it in" again, right after a save that earned a badge. */
const addForm = (size, theme, textScale) => offlineApp({ size, theme, textScale, routes: nearCurator }, async (page) => {
  const where = `add form ${size} ${theme} ${textScale}%`
  await saveWish(page)
  await until(page, '.toast-region .toast')
  await tab(page, 'Add')
  await press(page.getByRole('button', { name: 'Type it in' }))
  await until(page, '.wine-form-modal')
  const form = page.locator('.wine-form-modal')
  await heldDown(page, { 'the wine types': form.locator('.type-chips') }, where)
  await press(page.locator('.wine-form-modal .sheet-close'))
  await until(page, '.wine-form-modal', 'detached')
  await raised(page, where)
})

/** #843: "Rate it now" after a first save, where the badge toast arrives with the form. */
const rateNow = (size, theme, textScale) => offlineApp({ size, theme, textScale, routes: noWines }, async (page) => {
  const where = `rate it now ${size} ${theme} ${textScale}%`
  await tab(page, 'Add')
  await press(page.getByRole('button', { name: 'Type it in' }))
  await page.getByPlaceholder('e.g. Barolo Riserva').fill('First Wine')
  await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
  await press(page.locator('.wine-form-submit'))
  await press(page.getByRole('button', { name: 'Rate it now' }))
  await until(page, '.wine-form-modal')
  await until(page, '.badge-toast')
  const form = page.locator('.wine-form-modal')
  await heldDown(page, {
    'the name': form.getByPlaceholder('e.g. Barolo Riserva'),
    'the winery': form.getByLabel(/^Winery/),
    'the vintage': form.getByLabel(/^Vintage/),
  }, where)
})

/** #843: a wine opened while the toasts are up, and closed again. */
const wineSheet = (size, theme, textScale) => offlineApp({ size, theme, textScale, routes: nearJourney }, async (page) => {
  const where = `wine sheet ${size} ${theme} ${textScale}%`
  if (size === '375x667') await SE(page)
  await endJourney(page)
  await until(page, '.toast-region .toast')
  await press(page.locator('.cellar-segment-btn').nth(0))
  await press(page.getByRole('button', { name: /, show details$/ }).first())
  await until(page, '.wine-detail-sheet')
  await heldDown(page, { 'the close button': page.locator('.wine-detail-sheet .sheet-close') }, where)
  await press(page.locator('.wine-detail-sheet .sheet-close'))
  await until(page, '.wine-detail-sheet', 'detached')
  await later(200)
  await raised(page, where)
})

const overSheets = async () => {
  // Every size, theme and text size for the pictures; the reported cases otherwise.
  const every = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((scale) => [size, theme, scale])))
  const run = (flow, cases) => Promise.all((process.env.HARNESS_SHOTS ? every : cases).map((args) => flow(...args)))
  await run(addForm, [['375x667', 'white', 100]])
  await run(rateNow, [['375x667', 'red', 150], ['430x932', 'red', 100]])
  await run(wineSheet, [['375x667', 'red', 150]])
}

export const check = async () => {
  await Promise.all(['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => offlineWish(size, theme))))
  await Promise.all([
    offlineWish('375x667', 'white', true),
    comesDown(),
    online(saveWish, nearCurator, 'a badge'),
    online(endJourney, nearJourney, 'a journey'),
    crowded(),
  ])
  await overSheets()
}
