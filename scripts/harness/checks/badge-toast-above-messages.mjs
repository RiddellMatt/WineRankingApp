import assert from 'node:assert/strict'
import { createBackend } from '../backend.mjs'
import { showToast } from '../index.mjs'
import { later, tab, withApp } from '../check-helpers.mjs'

export const name = 'toasts: a badge or journey toast stands clear of the message and the offline pill, at every size (#800)'

/** The guest's wines, changed: one wine short of a badge or a journey. */
const guestWines = (change) => {
  const backend = createBackend({ account: 'guest' })
  return {
    'GET /rest/v1/wines': async (request) => {
      const answer = await backend.handle(request)
      return { ...answer, body: change(answer.body) }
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
  await page.getByRole('button', { name: /Save to your wishlist/ }).click()
  await page.getByPlaceholder('e.g. Barolo Riserva').fill('Third Wish')
  await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
  await page.locator('.wine-form-submit').click()
  await until(page, '.badge-toast')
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

export const check = async () => {
  await Promise.all(['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => offlineWish(size, theme))))
  await Promise.all([
    offlineWish('375x667', 'white', true),
    comesDown(),
    online(saveWish, nearCurator, 'a badge'),
    online(endJourney, nearJourney, 'a journey'),
    crowded(),
  ])
}
