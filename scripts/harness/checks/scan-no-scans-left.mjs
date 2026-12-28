import assert from 'node:assert/strict'
import { assertClearOfTabBar, finishSignIn, pageErrors } from '../index.mjs'
import { APPLE, SAVED, cardFaults, holdStoreChecks, isPro, later, looks, missedMember, planServer, saveSheet, scanCard, scanMenuPhoto, startMissed, startSignIn, tap, withApp } from '../check-helpers.mjs'

export const name = 'scan: with no free scans left the card reads the same photo on the phone or opens Pro, and scans it with AI once the plan is Pro (#775)'

const OUT = "You've used your free AI scans. Decanti Pro includes 30 menu and shelf scans a month."
const REFUSED = { status: 403, body: { error: OUT, code: 'pro_required', remaining: 0 } }
const WINES = { status: 200, body: { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 29 } }
/** The first words of the sheet each source opens (`lib/paywallCopy.ts`). */
const SHEET = { menu: 'Order the right bottle, every time', shelf: 'Pick the right bottle in the shop' }
const BUTTONS = { menu: ['Use basic scan', 'Go Pro'], shelf: ['Go Pro'] }

/** The server has none left. This phone still counts some, unless `counted`, when it knows. */
function server({ counted = false, answer = () => REFUSED, routes = {} } = {}) {
  const scan = { asked: 0 }
  scan.routes = {
    ...routes,
    'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, headers: { 'content-range': counted ? '*/99' : '*/0' }, body: '' }),
    'POST /functions/v1/scan-menu': () => (scan.asked++, answer(scan.asked)),
  }
  return scan
}
const sheet = (page) => page.locator('.pro-paywall')
const button = (page, label) => scanCard(page).getByRole('button', { name: label, exact: true })
const labels = (page) => scanCard(page).locator('button').allInnerTexts()
const closeSheet = async (page) => {
  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await sheet(page).waitFor({ state: 'detached' })
}
/** The sheet is up, with the words for this kind of scan. */
const sheetFor = async (page, mode, where) => {
  await sheet(page).waitFor()
  assert.equal(await sheet(page).locator('#pro-paywall-title').innerText(), SHEET[mode], where)
}
const upgradeLine = (page) => page.locator('.menu-scan-note').filter({ hasText: 'for more AI menu and shelf scans.' })
const go = async (page, title) => {
  await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: title, exact: true }).click()
  await page.waitForFunction((wanted) => document.querySelector('h1')?.innerText === wanted, title, { timeout: 8000 })
  await later(300)
}
const shot = async (page, what) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/775-${what}.png` })
}
/** "Use basic scan": the same photo, read here, with nothing sent and nothing asked for. */
async function readHere(page, scan, where) {
  const sent = scan.asked
  let pickers = 0
  page.on('filechooser', () => pickers++)
  await button(page, 'Use basic scan').click()
  await page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
  assert.match(await page.locator('.menu-results').innerText(), /Cabernet Sauvignon/i, `${where}: the same photo`)
  assert.equal(await page.locator('.menu-scan-note').filter({ hasText: 'Basic scan' }).innerText(), 'Basic scan, read on this phone.', where)
  await later(500)
  assert.deepEqual([scan.asked, pickers, await sheet(page).count()], [sent, 0, 0], `${where}: scans sent, pickers, Pro sheets`)
  // Still none left, and the line is back.
  assert.equal(await upgradeLine(page).count(), 1, where)
  assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /free AI scans? left/, where)
}

/** "Try again" comes first, drawn as the leading button. */
async function retryLeads(page, mode, where) {
  assert.deepEqual(await labels(page), mode === 'menu' ? ['Try again', 'Use basic scan'] : ['Try again'], where)
  assert.deepEqual(await scanCard(page).locator('.scan-failed-main').allInnerTexts(), ['Try again'], where)
}
/** The ad banner's room, as `setPendingAdSlot` in lib/bannerAds.ts claims it when the ad comes after the card. */
const adArrives = (page) => page.evaluate(() => {
  const root = document.documentElement
  root.style.setProperty('--banner-ad-height', '60px')
  root.style.setProperty('--banner-native-margin', '55px')
  root.style.setProperty('--banner-content-pad', '135px')
  root.classList.add('show-banner-ad', 'ad-banner-pending')
})
/** Every button of the card is on screen, wholly above the ad. */
async function assertAboveTheAd(page, where) {
  const top = await page.evaluate(() => {
    const slot = getComputedStyle(document.documentElement, '::after')
    return innerHeight - parseFloat(slot.bottom) - parseFloat(slot.height)
  })
  for (const each of await scanCard(page).getByRole('button').all()) {
    const box = await each.boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= top, `${where}: ${await each.innerText()} ${box.y}-${box.y + box.height}, ad from ${top}`)
  }
}

export const check = async () => {
  const cases = [
    // 1, 3, 4, 5, 12: every look, with Apple's bar; then 2 at each.
    ...looks.flatMap((look) => ['menu', 'shelf', 'shelf, counted'].map((what) => async () => {
      const mode = what.split(',')[0]
      const account = look.theme === 'red' ? 'guest' : 'free'
      const where = `${account}, ${what}, ${Object.values(look).join(' ')}`
      const counted = what !== mode
      const scan = server({ counted })
      await withApp({ account, ...look, tabBar: 'ios', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, mode)
        await sheetFor(page, mode, `${where}: by itself, as before`)
        await closeSheet(page)
        await later(400)
        assert.deepEqual(await scanCard(page).locator('p').allInnerTexts(), ['No free AI scans left', counted ? 'Pro includes shelf scans.' : OUT], where)
        assert.deepEqual(await labels(page), BUTTONS[mode], where)
        assert.equal(await upgradeLine(page).count(), 0, `${where}: one way to Pro at a time`)
        const all = await scanCard(page).getByRole('button').all()
        if (look.textScale > 100) await all.at(-1).scrollIntoViewIfNeeded()
        assert.deepEqual(await cardFaults(scanCard(page)), [], where)
        for (const each of all) {
          await assertClearOfTabBar(each)
          const box = await each.boundingBox()
          assert.ok(box.y >= 0 && box.width >= 44 && box.height >= 44, `${where}: ${JSON.stringify(box)}`)
        }
        await shot(page, `${what.replace(', ', '-')}-${Object.values(look).join('-')}`)
        for (let again = 0; again < 2; again++) {
          await button(page, 'Go Pro').click()
          await sheetFor(page, mode, where)
          await closeSheet(page)
          assert.deepEqual(await labels(page), BUTTONS[mode], where)
        }
        assert.equal(scan.asked, counted ? 0 : 1, where)
        if (mode === 'menu') await readHere(page, scan, where)
        assert.deepEqual(pageErrors(page), [], where)
      })
    })),

    // 6: another tab and back, and a refusal that landed there. 7: then no signal.
    ...['before', 'meanwhile'].map((refused) => async () => {
      const held = Promise.withResolvers()
      const scan = server({ answer: () => held.promise })
      await withApp({ account: 'guest', tabBar: 'ios', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        while (scan.asked === 0) await later(50)
        if (refused === 'before') {
          held.resolve(REFUSED)
          await sheet(page).waitFor()
          await closeSheet(page)
        }
        await go(page, 'Cellar')
        held.resolve(REFUSED)
        await later(1500)
        assert.equal(await sheet(page).count(), 0, 'no sheet over the cellar')
        await go(page, 'Add')
        await scanCard(page).waitFor()
        assert.equal(await sheet(page).count(), 0, 'nor on the way back')
        assert.deepEqual(await labels(page), BUTTONS.menu, refused)
        if (refused === 'meanwhile') {
          await page.context().setOffline(true)
          await later(500)
          await shot(page, 'offline')
          for (const label of BUTTONS.menu) await assertClearOfTabBar(button(page, label))
          await button(page, 'Go Pro').click()
          await sheetFor(page, 'menu', 'offline')
          await later(500)
          assert.equal(await sheet(page).locator('.form-error').count(), 0, 'offline: no error')
          await shot(page, 'offline-sheet')
          await closeSheet(page)
        }
        await readHere(page, scan, refused)
        assert.deepEqual(pageErrors(page), [], refused)
      })
    }),

    // 8: nothing on the photo, and a reader that fails.
    ...[
      ["Couldn't spot any wines", ['Please close the door']],
      ["Couldn't read that photo", undefined],
    ].map(([title, lines]) => async () => {
      const scan = server()
      await withApp({ account: 'free', routes: scan.routes }, async (page) => {
        if (!lines) await page.route('**/ocr/**', (route) => route.abort())
        await scanMenuPhoto(page, 'menu', lines)
        await sheet(page).waitFor()
        await closeSheet(page)
        await button(page, 'Use basic scan').click()
        await scanCard(page).getByText(title).waitFor({ timeout: 60_000 })
        assert.deepEqual((await labels(page)).map((label) => label.trim()), ['Try another photo'], title)
        assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /Reading menu…/, title)
        assert.equal(await upgradeLine(page).count(), 1, title)
      })
    }),

    // 9: Pro from the card's own sheet. The server has it, or hasn't caught up.
    ...['menu', 'shelf', 'shelf, counted'].flatMap((what) => [true, false].map((linked) => async () => {
      const mode = what.split(',')[0]
      const where = `${what}, ${linked ? 'linked' : 'not linked'}`
      const plan = planServer('free')
      let answer = REFUSED
      const scan = server({ counted: what !== mode, answer: () => answer, routes: plan.routes })
      await withApp({ account: 'free', store: true, routes: scan.routes }, async (page) => {
        await holdStoreChecks(page)
        await scanMenuPhoto(page, mode)
        await sheet(page).waitFor()
        await closeSheet(page)
        const before = scan.asked
        await button(page, 'Go Pro').click()
        if (linked) {
          plan.set({ is_pro: true })
          answer = WINES
        }
        await tap(page, 'Restore purchases')
        await isPro(page)
        await sheet(page).waitFor({ state: 'detached' })
        await retryLeads(page, mode, where)
        await shot(page, `went-pro-${mode}`)
        await button(page, 'Try again').click()
        if (linked) await page.locator('.menu-result').first().waitFor()
        else {
          await scanCard(page).getByText("Pro isn't linked yet").waitFor()
          assert.ok(!(await labels(page)).includes('Go Pro'), where)
        }
        assert.equal(scan.asked, before + 1, `${where}: the same photo, sent once`)
        assert.equal(await page.getByText('No free AI scans left').count(), 0, where)
        assert.equal(await sheet(page).count(), 0, where)
      })
    })),

    // A guest who saves the account from the card's sheet has free scans again: the same photo, no Pro needed.
    ...['menu', 'shelf', 'shelf, counted'].map((what) => async () => {
      const mode = what.split(',')[0]
      let answer = REFUSED
      const scan = server({ answer: () => answer })
      // The shelf's guest has used both guest scans; a saved account has three more.
      if (what !== mode) scan.routes['HEAD /rest/v1/menu_scan_usage'] = () => ({ status: 200, headers: { 'content-range': '*/2' }, body: '' })
      await withApp({ account: 'guest', phone: 'ios', tabBar: 'ios', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, mode)
        await sheet(page).waitFor()
        await closeSheet(page)
        const before = scan.asked
        await button(page, 'Go Pro').click()
        await tap(page, 'Save your account to continue')
        await saveSheet(page).waitFor()
        await startSignIn(page, APPLE)
        answer = WINES
        await finishSignIn(page)
        await page.locator('.toast').filter({ hasText: SAVED }).waitFor()
        await saveSheet(page).waitFor({ state: 'detached' })
        if (await sheet(page).count()) await closeSheet(page)
        await page.getByText(/free AI scans left\./).waitFor()
        await retryLeads(page, mode, what)
        await shot(page, `saved-${mode}`)
        await button(page, 'Try again').click()
        await page.locator('.menu-result').first().waitFor()
        assert.equal(scan.asked, before + 1, `${what}: the same photo, sent once`)
        // The stand-in phone has no keyboard plugin.
        assert.deepEqual(pageErrors(page).filter((error) => !error.startsWith('"Keyboard" plugin')), [], what)
      })
    }),

    // The ad banner comes after the card is up: the buttons move clear of it.
    ...looks.flatMap((look) => ['menu', 'shelf'].map((mode) => async () => {
      const where = `ad, ${mode}, ${Object.values(look).join(' ')}`
      const scan = server()
      await withApp({ account: 'free', ...look, tabBar: 'ios', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, mode)
        await sheet(page).waitFor()
        await closeSheet(page)
        await later(400)
        await adArrives(page)
        await later(400)
        await shot(page, `ad-${mode}-${Object.values(look).join('-')}`)
        await assertAboveTheAd(page, where)
      })
    })),

    // 10: a missed member with no live subscription after all.
    ...['menu', 'shelf'].map((mode) => async () => {
      // The count is read again when the plan turns free, so here it agrees with the refusal, as the real server's does.
      const scan = server({ counted: true })
      await missedMember({ extraRoutes: scan.routes }, async (page, store) => {
        await startMissed(page, store)
        await scanMenuPhoto(page, mode)
        await scanCard(page).getByText("Pro isn't linked yet").waitFor()
        assert.ok(!(await labels(page)).includes('Go Pro'), mode)
        await button(page, 'Try again').click()
        await store.asked(2)
        store.answer(2, 'inactive')
        await scanCard(page).getByText('No free AI scans left').waitFor()
        await later(500)
        assert.equal(await sheet(page).count(), 0, 'no sheet by itself')
        assert.deepEqual(await labels(page), BUTTONS[mode], mode)
        assert.equal(await upgradeLine(page).count(), 0, mode)
        await button(page, 'Go Pro').click()
        await sheetFor(page, mode, mode)
        await closeSheet(page)
        if (mode === 'menu') await readHere(page, scan, 'no live subscription')
      })
    }),

    // 12 with motion on: the card still comes into view while the sheet slides over it.
    ...['menu', 'shelf'].map((mode) => async () => {
      const scan = server()
      await withApp({ account: 'guest', tabBar: 'ios', routes: scan.routes }, async (page) => {
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await scanMenuPhoto(page, mode)
        await sheet(page).waitFor()
        await later(1000)
        await closeSheet(page)
        await later(1000)
        for (const label of BUTTONS[mode]) await assertClearOfTabBar(button(page, label))
      })
    }),
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next(), next()])
}
