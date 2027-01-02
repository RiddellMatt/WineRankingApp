import assert from 'node:assert/strict'
import { assertClearOfTabBar, finishSignIn, pageErrors } from '../index.mjs'
import { APPLE, cardFaults, CHECKING, DOWN, failNextList, holdReads, holdStoreChecks, isPro, later, looks, NONE_LEFT, planServer, SAVED, saveSheet, scanCard, scanCounter, scanMenuPhoto, startSignIn, tap, withApp } from '../check-helpers.mjs'

export const name = 'scan: with no free AI scan left, every way to a new shelf photo opens the Pro sheet before the camera; labels, menus, Pro and a count not known yet still get the camera (#1070)'

const LIST = [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }, { name: 'Orchard Bend Malbec', vintage: '2020', price: '$39' }]
const wines = (_, remaining) => ({ wines: LIST, remaining })
const COUNT = 'HEAD /rest/v1/menu_scan_usage'
const used = (count) => ({ status: 200, headers: { 'content-range': `*/${count}` }, body: '' })
const LINE = 'No free AI scans left. Pro includes shelf scans.'
const CAMERA = 'Scan a shop shelf'
const OLD_LINE = 'Upgrade for more AI menu and shelf scans.'
/** Analytics is on, so that what a tap records can be counted. */
const app = (options, run) => withApp({ ...options, events: true }, run)
const paywalls = (page) => page.evaluate(() => window.harnessEvents.filter((event) => event.name === 'paywall_viewed').map((event) => event.props.source))
/** How often the Add tab says these words. */
const said = async (page, words) => (await onPage(page)).split(words).length - 1
/** Shelf is locked and the page says why once, without the older way to Pro under it. */
async function saysWhyOnce(page, where) {
  assert.equal(await page.locator('.scan-hub').getByText(LINE).count(), 1, `${where}: the line, once`)
  assert.equal(await said(page, OLD_LINE), 0, `${where}: no second offer`)
}

const openAdd = async (page) => {
  await page.locator('.tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'Add' }).first().evaluate((each) => each.click())
  await page.locator('.finder').waitFor()
}
const mode = (page, kind) => page.locator('.finder-modes').getByText(kind, { exact: true }).click()
const finder = (page, button) => page.locator('.finder').getByRole('button', { name: button, exact: true })
const sheet = (page) => page.locator('.pro-paywall')
const closeSheet = async (page) => {
  await sheet(page).getByRole('button', { name: 'Close' }).first().click()
  await sheet(page).waitFor({ state: 'detached' })
}
/** What the tap opens: the camera or the photos. Gives the picker, to choose a photo with. */
async function picks(page, button, from, where) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), button.click()])
  assert.equal(await chooser.element().evaluate((input) => (input.getAttribute('capture') ? 'camera' : 'photos')), from, where)
  assert.equal(await sheet(page).count(), 0, `${where}: no Pro sheet`)
  return chooser
}
const photo = async (page) => ({ name: 'photo.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 200 } }) })
/** What is on the Add tab, apart from the sheet. */
const onPage = (page) => page.locator('.scan-hub').innerText()
/** Each tap opens the shelf's Pro sheet, twice, with no camera, photos or consent question, and leaves the page as it was. */
async function opensPro(page, buttons, where) {
  let choosers = 0
  const count = () => choosers++
  page.on('filechooser', count)
  const before = await onPage(page)
  for (const button of [...buttons, ...buttons]) {
    const seen = (await paywalls(page)).length
    await button.click()
    await sheet(page).waitFor({ timeout: 5000 })
    assert.equal(await sheet(page).locator('#pro-paywall-title').innerText(), 'Pick the right bottle in the shop', where)
    await later(300)
    assert.equal(await page.locator('.ai-consent-sheet').count(), 0, `${where}: no consent question`)
    assert.deepEqual((await paywalls(page)).slice(seen), ['shelf_scan'], `${where}: one paywall_viewed for the opening`)
    await closeSheet(page)
    assert.equal(await onPage(page), before, `${where}: the page is as it was`)
  }
  assert.equal(choosers, 0, `${where}: no camera or photos`)
  page.off('filechooser', count)
}
/** The button shows the lock and is called Go Pro, and the frame says why. */
async function locked(page, where) {
  await finder(page, 'Go Pro').waitFor({ timeout: 8000 })
  assert.equal(await page.locator('.finder-shutter.is-locked').count(), 1, where)
  assert.equal(await page.locator('.finder-words p').innerText(), LINE, where)
  await saysWhyOnce(page, where)
}
const shot = async (page, what) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/1070-${what}.png` })
}

export const check = async () => {
  const cases = [
    // 1, 3, 4, 5, 12: every look. Nobody has answered the consent question, so it would be asked after a photo.
    ...looks.map((look) => async () => {
      const account = look.theme === 'red' ? 'guest' : 'free'
      const where = `${account}, ${Object.values(look).join(' ')}`
      await app({ account, ...look, tabBar: 'ios', aiScan: 'unset', routes: { [COUNT]: () => used(account === 'guest' ? 2 : 5) } }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        await locked(page, where)
        await later(300)
        assert.deepEqual(await cardFaults(page.locator('.finder-words')), [], where)
        for (const button of [finder(page, 'Go Pro'), finder(page, 'Photos')]) await assertClearOfTabBar(button)
        await shot(page, `locked-${Object.values(look).join('-')}`)
        await opensPro(page, [finder(page, 'Go Pro'), finder(page, 'Photos')], where)
        assert.equal(await scanCard(page).count(), 0, `${where}: no failure card`)
        await finder(page, 'Go Pro').click()
        await sheet(page).waitFor()
        await later(400)
        await shot(page, `sheet-${Object.values(look).join('-')}`)
        await closeSheet(page)
        // The free account's cellar is full, so its label button has a lock of its own.
        for (const [kind, button] of [...(account === 'guest' ? [['Label', 'Scan label']] : []), ['Menu', 'Scan a menu']]) {
          await mode(page, kind)
          await picks(page, finder(page, button), 'camera', `${where}, ${kind}`)
          await picks(page, finder(page, 'Photos'), 'photos', `${where}, ${kind}`)
        }
        assert.deepEqual(pageErrors(page), [], where)
      })
    }),

    // 2, 3: the last scan was a shelf. Its results stay, and both ways to more of it open the sheet.
    async () => {
      const server = scanCounter({ used: 4, answer: wines })
      await app({ account: 'free', tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, 'shelf')
        await page.getByText('2 wines on this shelf').waitFor()
        await later(500)
        await shot(page, 'results')
        const more = ['Scan again', 'Add another photo'].map((label) => page.getByRole('button', { name: label }))
        await saysWhyOnce(page, 'shelf results')
        await opensPro(page, [...more, finder(page, 'Go Pro')], 'shelf results')
        assert.equal(await page.locator('.menu-result').count(), 2)
        assert.equal(server.scans, 1)
      })
    },

    // 2, 3: a failed shelf card. Another photo needs Pro, so its button is named for that, and the card says why (#1008).
    async () => {
      const server = scanCounter({ used: 4, answer: () => ({ wines: [], remaining: 0 }) })
      await app({ account: 'free', tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, 'shelf')
        const goPro = scanCard(page).getByRole('button', { name: 'Go Pro' })
        await goPro.waitFor()
        await later(500)
        await shot(page, 'failed-card')
        assert.deepEqual([await scanCard(page).getByRole('button').count(), await said(page, NONE_LEFT), await said(page, LINE), await said(page, OLD_LINE)], [1, 1, 0, 0], 'failed shelf card: why, once')
        await opensPro(page, [goPro], 'failed shelf card')
        assert.match(await scanCard(page).innerText(), /Couldn't read any labels/)
      })
    },

    // 5: after a menu, Scan again asks for a photo and reads it on the phone, while the shelf is locked.
    async () => {
      const server = scanCounter({ used: 4, answer: wines })
      await app({ account: 'free', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await page.getByText('2 wines on this menu').waitFor()
        await picks(page, page.getByRole('button', { name: 'Scan again' }), 'photos', 'menu results')
        await scanMenuPhoto(page, 'menu')
        await page.locator('.menu-result').filter({ hasText: 'Both Ridge' }).waitFor({ timeout: 60_000 })
        assert.deepEqual([server.scans, await sheet(page).count()], [1, 0], 'the free scan on the phone')
        assert.equal(await said(page, OLD_LINE), 1, 'menu results')
        await mode(page, 'Shelf')
        await saysWhyOnce(page, 'shelf over menu results')
        await opensPro(page, [finder(page, 'Go Pro')], 'shelf over menu results')
        // Menu and Label are as they were.
        await mode(page, 'Menu')
        assert.deepEqual([await said(page, OLD_LINE), await said(page, LINE)], [1, 0], 'back on Menu')
        await mode(page, 'Label')
        assert.deepEqual([await said(page, OLD_LINE), await said(page, LINE)], [1, 0], 'on Label')
      })
    },

    // 6: not known yet, then known. The camera opens until it is, and the lock comes without leaving the tab.
    async () => {
      const held = Promise.withResolvers()
      let count = used(5)
      await app({ account: 'free', routes: { [COUNT]: () => count } }, async (page) => {
        count = held.promise
        await page.reload()
        await page.locator('.wine-list').first().waitFor()
        await openAdd(page)
        await mode(page, 'Shelf')
        await picks(page, finder(page, CAMERA), 'camera', 'count on its way')
        await picks(page, finder(page, 'Photos'), 'photos', 'count on its way')
        held.resolve(used(5))
        await locked(page, 'the count came')
        await opensPro(page, [finder(page, 'Go Pro')], 'the count came')
      })
    },
    // 6: couldn't be read. The server refuses the photo, as before, and from then on it is known.
    async () => {
      const refused = { status: 403, body: { error: "You've used your free AI scans.", code: 'pro_required', remaining: 0 } }
      await app({ account: 'free', routes: { [COUNT]: () => DOWN, 'POST /functions/v1/scan-menu': () => refused } }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        const chooser = await picks(page, finder(page, CAMERA), 'camera', 'count not read')
        await chooser.setFiles(await photo(page))
        await sheet(page).waitFor()
        await closeSheet(page)
        assert.match(await scanCard(page).innerText(), /No free AI scans left/)
        // The card says it, so the page doesn't say it again.
        assert.deepEqual([await said(page, 'No free AI scans left'), await said(page, OLD_LINE)], [1, 0], 'refusal card')
        await opensPro(page, [finder(page, 'Go Pro')], 'after the refusal')
      })
    },

    // 6: the plan isn't known yet. The camera opens, as for an unknown count, and the lock comes with the answer.
    async () => {
      const server = planServer('free')
      const held = holdReads(server)
      await app({ account: 'free', routes: { ...server.routes, [COUNT]: () => used(5) } }, async (page) => {
        held.at(1)
        await page.reload()
        await held.asked
        await page.locator('.tabs-dock').waitFor()
        await openAdd(page)
        await mode(page, 'Shelf')
        await later(1000)
        assert.equal(await page.locator('.finder-shutter.is-locked').count(), 0, 'plan on its way')
        await picks(page, finder(page, CAMERA), 'camera', 'plan on its way')
        await picks(page, finder(page, 'Photos'), 'photos', 'plan on its way')
        await held.release()
        await locked(page, 'the plan came')
        await opensPro(page, [finder(page, 'Go Pro')], 'the plan came')
      })
    },
    // 6: the plan couldn't be read and none is saved on the phone: a Pro member on a new phone isn't locked out.
    async () => {
      const server = planServer('pro')
      server.down = DOWN
      await app({ account: 'pro', routes: { ...server.routes, [COUNT]: () => used(5) } }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        await later(1500)
        assert.equal(await page.locator('.finder-shutter.is-locked').count(), 0, 'plan not read')
        await picks(page, finder(page, CAMERA), 'camera', 'plan not read')
        await picks(page, finder(page, 'Photos'), 'photos', 'plan not read')
      })
    },

    // 7: Pro with none left this month, and a free account with one left.
    ...[['pro', 99], ['free', 4]].map(([account, count]) => async () => {
      await app({ account, routes: { [COUNT]: () => used(count) } }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        await later(1000)
        await picks(page, finder(page, CAMERA), 'camera', account)
        await picks(page, finder(page, 'Photos'), 'photos', account)
      })
    }),

    // 8: a scan that waits to be given back: no lock, and the next photo asks for it back first.
    async () => {
      const server = scanCounter({ used: 4, answer: wines, asks: (n) => (n === 1 ? DOWN : undefined) })
      await app({ account: 'free', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, 'shelf')
        await scanCard(page).getByText(CHECKING).waitFor()
        const chooser = await picks(page, finder(page, CAMERA), 'camera', 'waiting to be given back')
        await chooser.setFiles(await photo(page))
        await page.getByText('2 wines on this shelf').waitFor()
        assert.deepEqual([server.asked.length, server.scans], [2, 2])
        await opensPro(page, [finder(page, 'Go Pro')], 'given back and used')
      })
    },

    // 9: a guest saves the account from the sheet. The new count comes, or can't be read.
    ...[true, false].map((read) => async () => {
      const where = `saved, count ${read ? 'read' : 'not read'}`
      let count = used(2)
      await app({ account: 'guest', phone: 'ios', tabBar: 'ios', routes: { [COUNT]: () => count } }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        await locked(page, where)
        await finder(page, 'Go Pro').click()
        if (!read) count = DOWN
        await tap(page, 'Save your account to continue')
        await saveSheet(page).waitFor()
        await startSignIn(page, APPLE)
        await finishSignIn(page)
        await page.locator('.toast').filter({ hasText: SAVED }).waitFor()
        await saveSheet(page).waitFor({ state: 'detached' })
        if (await sheet(page).count()) await closeSheet(page)
        if (read) await page.getByText('3 free AI scans left').waitFor()
        await picks(page, finder(page, CAMERA), 'camera', where)
        assert.equal(await page.locator('.finder-shutter.is-locked').count(), 0, where)
      })
    }),

    // 10: Pro from the sheet. The lock goes, and the next tap is the camera.
    async () => {
      const plan = planServer('free')
      await app({ account: 'free', store: true, routes: plan.routes }, async (page) => {
        await holdStoreChecks(page)
        await openAdd(page)
        await mode(page, 'Shelf')
        await locked(page, 'before Pro')
        await finder(page, 'Go Pro').click()
        plan.set({ is_pro: true })
        await tap(page, 'Restore purchases')
        await isPro(page)
        await sheet(page).waitFor({ state: 'detached' })
        await picks(page, finder(page, CAMERA), 'camera', 'Pro')
      })
    },

    // 11: no signal. Known to be 0: the sheet, without an error. Not known: the camera, then the offline message.
    async () => {
      await app({ account: 'free', tabBar: 'ios' }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        await locked(page, 'online')
        await page.context().setOffline(true)
        await later(500)
        await shot(page, 'offline')
        await opensPro(page, [finder(page, 'Go Pro'), finder(page, 'Photos')], 'offline')
        await finder(page, 'Go Pro').click()
        await later(500)
        assert.equal(await sheet(page).locator('.form-error').count(), 0, 'offline: no error')
      })
    },
    async () => {
      await app({ account: 'free', offline: true }, async (page) => {
        await openAdd(page)
        await mode(page, 'Shelf')
        const chooser = await picks(page, finder(page, CAMERA), 'camera', 'offline, count not known')
        await chooser.setFiles(await photo(page))
        await scanCard(page).getByText("You're offline").waitFor()
        assert.equal(await sheet(page).count(), 0)
      })
    },
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next()])
}
