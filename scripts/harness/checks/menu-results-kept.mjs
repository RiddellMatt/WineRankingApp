import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { finishSignIn } from '../index.mjs'
import { deleteWine, fillEmail, later, openResult, savedUser, saveWine, scanCard, scanMenuPhoto, submit, tab, withApp } from '../check-helpers.mjs'

export const name = 'a menu or shelf scan is kept while another tab shows: results, cards, place on the page, a scan still running and a failure; never for another account (#695)'

const wine = (title, price) => ({ name: title, vintage: '2021', price })
const LIST = ['Plain Creek Pinot Noir', 'Hill House Sancerre', 'Orchard Bend Malbec', 'Stone Gate Merlot', 'Long Field Syrah', 'Old Mill Zinfandel', 'River Bend Chardonnay', 'North Slope Riesling'].map((title, n) => wine(title, `$${40 + n}`))
const SHORT = [wine('Red Door Tempranillo', '$31'), wine('Second Row Merlot', '$30')]
const LABEL = { label: { name: 'Label Wine', winery: 'Plain', vintage: 2020, type: 'Red', uncertain: [] }, remaining: 1 }
const FOUND = (wines, remaining = 2) => ({ status: 200, body: { wines, remaining } })
const REFUSED = { status: 403, body: { error: "You've used your free AI scans.", code: 'pro_required', remaining: 0 } }

/** Answers each scan in turn; one given as a promise is held until it settles. */
function scans(...answers) {
  const seen = { asked: 0, routes: {} }
  seen.routes['POST /functions/v1/scan-menu'] = () => answers[Math.min(seen.asked++, answers.length - 1)]
  return seen
}
/** Quiz answers that love Malbec. */
const QUIZ = {
  version: 1, target: { sweetness: 5, tannin: 75, acidity: 40, body: 80, fizz: 20 },
  types: { Red: 7.5, White: 5.5, 'Rosé': 5.5, Sparkling: 4.5, Dessert: 5.5, Fortified: 5.5, Orange: 5.5 },
  grapes: { malbec: 8.5 }, adventure: 0.5, answers: { types: ['Red'], grapes: { malbec: 'love' } }, completedAt: 1,
}
const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => ({ size, theme, tabBar: 'ios' })))
const plain = looks[0]
const go = async (page, title) => {
  await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: title, exact: true }).click()
  await page.waitForFunction((wanted) => document.querySelector('h1')?.innerText === wanted, title, { timeout: 8000 })
    .catch(async () => assert.fail(`tapped ${title}, but "${await page.locator('h1').first().innerText()}" shows`))
  await later(200)
}
const away = async (page, title = 'Cellar') => {
  await go(page, title)
  await page.locator('.menu-scan').waitFor({ state: 'detached' })
}
const back = async (page) => {
  await go(page, 'Add')
  await page.locator('.menu-scan').waitFor()
  await later(500)
}
const results = (page, count) => page.waitForFunction((wanted) => document.querySelectorAll('.menu-result').length === wanted, count, { timeout: 60_000 })
const card = (page, title) => page.locator('.menu-result').filter({ hasText: title })
const button = (page, words) => page.getByRole('button', { name: words, exact: true })
const overlay = (page) => page.locator('.scan-pour-overlay')
const topOf = (page) => page.locator('.menu-results-header').evaluate((el) => Math.round(el.getBoundingClientRect().top - document.querySelector('.content').getBoundingClientRect().top))
/** New results are brought to their header, or as near as the page can go when all that follows is shorter than the screen. */
const atHeader = async (page, why) => {
  const atEnd = await page.locator('.content').evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
  const top = await topOf(page)
  assert.ok(Math.abs(top) < 60 || (atEnd && top > 0), `${why}: the header is at ${top}`)
}
/** All of the scan's words, which wines and sliders are open, and where the page is. */
const seen = async (page) => ({
  words: await page.locator('.menu-scan').innerText(),
  open: await page.locator('.menu-open, .menu-taste-toggle').evaluateAll((toggles) => toggles.map((toggle) => toggle.getAttribute('aria-expanded'))),
  at: await page.locator('.content').evaluate((el) => Math.round(el.scrollTop)),
})
const shot = async (page, what, look) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/695-${what}-${look.theme}-${look.size}.png` })
}
/** Nothing of a scan on the Add tab. */
const empty = async (page, where) => assert.equal(await page.locator('.menu-result, .scan-failed-card, .scan-pour-overlay').count(), 0, where)
const choose = (page) => page.evaluate(() => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 40 })
  return canvas.toDataURL('image/png').split(',')[1]
}).then((data) => ({ name: 'shelf.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }))

export const check = async () => {
  const run = [
    // 1, 3, 4, 9: every tab and back, at both sizes and themes.
    ...looks.map((look) => async () => {
      const scan = scans(FOUND(LIST, 28), FOUND(SHORT, 27))
      await withApp({ account: 'pro', ...look, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        await later(600)
        await atHeader(page, 'new results open at their header')
        const saved = card(page, 'Pinot Noir')
        await openResult(saved)
        await saved.locator('.menu-taste-toggle').click()
        await saved.getByRole('button', { name: 'Save to try' }).click()
        await saved.getByRole('button', { name: 'Saved to try' }).waitFor()
        await card(page, 'Malbec').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await later(500)
        const before = await seen(page)
        assert.ok(before.at > 200)
        assert.equal(before.open.filter((open) => open === 'true').length, 2, 'the walk needs one wine open, and its sliders')
        assert.match(before.words, /28 AI scans left this month/)
        await shot(page, 'before', look)
        for (const other of ['Cellar', 'Stats', 'Social', 'More']) {
          await away(page, other)
          await back(page)
          assert.deepEqual(await seen(page), before, `${other} and back, ${look.theme} ${look.size}`)
        }
        await shot(page, 'after', look)
        assert.equal(scan.asked, 1, 'no second scan')
        // Taken off the wishlist again, the card stops saying it is there.
        await go(page, 'Cellar')
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.getByRole('button', { name: /^Remove .*Plain Creek Pinot Noir/ }).evaluate((el) => el.click())
        await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
        await page.getByRole('alertdialog').waitFor({ state: 'detached' })
        await back(page)
        await saved.getByRole('button', { name: 'Save to try' }).waitFor()
        await scanMenuPhoto(page, 'menu')
        await results(page, SHORT.length)
        await later(600)
        assert.doesNotMatch(await page.locator('.menu-results').innerText(), /Malbec/, 'a new scan replaces the list')
        assert.ok((await topOf(page)) >= 0, 'and is shown from its header')
      })
    }),
    // 4: nothing in the cellar, and rows with little room, one of them open: large text, or a 360 wide phone. A slip adds up over returns.
    ...[['375x667', 115], ['375x667', 135], ['430x932', 150], ['360x780', 100]].map(([size, textScale]) => async () => {
      const [width, height] = size.split('x').map(Number)
      const scan = scans(FOUND(LIST))
      const look = { ...plain, size: width === 360 ? '375x667' : size, textScale }
      await withApp({ account: 'signed-out', ...look, routes: scan.routes }, async (page) => {
        await page.setViewportSize({ width, height })
        await page.getByRole('button', { name: /Try it first/ }).click()
        await page.getByRole('navigation', { name: 'Tab bar' }).waitFor()
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        await later(600)
        assert.equal(await page.locator('.menu-result.is-unranked').count(), LIST.length, 'the walk needs unranked wines')
        await openResult(card(page, 'Pinot Noir'))
        await card(page, 'Merlot').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
        await later(500)
        const before = await seen(page)
        assert.ok(before.at > 500)
        await shot(page, `narrow-${textScale}-before`, { ...look, size })
        const trail = [before.at]
        for (const other of ['Cellar', 'Stats', 'Social', 'More', 'Cellar']) {
          await away(page, other)
          await back(page)
          trail.push((await seen(page)).at)
        }
        await shot(page, `narrow-${textScale}-after`, { ...look, size })
        assert.deepEqual(trail, trail.map(() => before.at), `${size} at ${textScale}%: ${trail.join(' -> ')}`)
      })
    }),
    // 5: left while the scan runs.
    ...looks.map((look) => async () => {
      const held = Promise.withResolvers()
      const scan = scans(held.promise)
      await withApp({ account: 'guest', ...look, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await overlay(page).waitFor()
        while (scan.asked === 0) await later(50)
        await away(page)
        assert.equal(await overlay(page).count(), 0, 'the scanning screen is not over another tab')
        await back(page)
        await overlay(page).getByRole('button', { name: 'Cancel' }).waitFor()
        await shot(page, 'scanning', look)
        await away(page, 'Social')
        held.resolve(FOUND(LIST))
        await later(800)
        await back(page)
        await results(page, LIST.length)
        await later(600)
        assert.equal(await overlay(page).count(), 0)
        await atHeader(page, 'results not seen yet open at their header')
        assert.match(await page.locator('.menu-scan-quota').innerText(), /^2 free AI scans left/)
        assert.equal(scan.asked, 1, 'one request')
        await shot(page, 'landed', look)
      })
    }),
    // 5, 7, 9: Cancel after coming back: nothing the first time, then the list there was.
    async () => {
      const [first, last] = [Promise.withResolvers(), Promise.withResolvers()]
      const scan = scans(first.promise, FOUND(LIST), last.promise)
      await withApp({ account: 'guest', ...plain, routes: scan.routes }, async (page) => {
        await go(page, 'Add')
        const idle = await page.locator('.menu-scan').innerText()
        const cancel = async (asked) => {
          while (scan.asked < asked) await later(50)
          await away(page)
          await back(page)
          await overlay(page).getByRole('button', { name: 'Cancel' }).click()
          await overlay(page).waitFor({ state: 'detached' })
        }
        await scanMenuPhoto(page, 'menu')
        await cancel(1)
        first.resolve(FOUND(SHORT))
        await away(page)
        await back(page)
        assert.equal(await page.locator('.menu-scan').innerText(), idle, 'as on a first visit')
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        const before = (await seen(page)).words
        await scanMenuPhoto(page, 'menu')
        await cancel(3)
        last.resolve(FOUND(SHORT))
        await away(page)
        await back(page)
        assert.equal((await seen(page)).words, before, 'the old list is back')
      })
    },
    // 6: a refusal that lands on another tab opens nothing there.
    ...looks.map((look) => async () => {
      const held = Promise.withResolvers()
      const scan = scans(held.promise, REFUSED)
      await withApp({ account: 'guest', ...look, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        while (scan.asked === 0) await later(50)
        await away(page)
        held.resolve(REFUSED)
        await later(1500)
        assert.equal(await page.locator('.pro-paywall, [role=dialog]').count(), 0, 'no Pro sheet over the cellar')
        await back(page)
        await scanCard(page).getByText('No free AI scans left').waitFor()
        assert.equal(await page.locator('.pro-paywall, [role=dialog]').count(), 0, 'nor on the way back')
        await shot(page, 'refused', look)
      })
    }),
    // 6: a failure that can be tried again keeps its photo.
    async () => {
      const scan = scans({ status: 500, body: { error: 'down', code: 'upstream_error' } }, FOUND(LIST))
      await withApp({ account: 'guest', ...plain, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        const said = await scanCard(page).innerText()
        await away(page)
        await back(page)
        assert.equal(await scanCard(page).innerText(), said)
        await scanCard(page).getByRole('button', { name: 'Try again' }).click()
        await results(page, LIST.length)
        assert.equal(scan.asked, 2)
      })
    },
    // 6: no wines found, and its other photo.
    async () => {
      const scan = scans(FOUND([]), FOUND(SHORT))
      await withApp({ account: 'guest', ...plain, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        const said = await scanCard(page).innerText()
        await away(page)
        await back(page)
        assert.equal(await scanCard(page).innerText(), said)
        const picker = page.waitForEvent('filechooser')
        await scanCard(page).getByRole('button', { name: 'Try another photo' }).click()
        await (await picker).setFiles(await choose(page))
        await results(page, SHORT.length)
      })
    },
    // 2, 6: refused offline, then read on this phone from the same photo, and its note.
    async () => {
      const scan = scans(FOUND(LIST))
      await withApp({ account: 'guest', ...plain, routes: scan.routes }, async (page) => {
        await go(page, 'Add')
        await page.context().setOffline(true)
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).getByText("You're offline").waitFor()
        await away(page)
        await back(page)
        await scanCard(page).getByRole('button', { name: 'Use basic scan' }).click()
        await page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
        await later(600)
        const before = await seen(page)
        assert.match(before.words, /Basic scan, read on this phone\./)
        await away(page)
        await back(page)
        assert.deepEqual(await seen(page), before)
        assert.equal(scan.asked, 0)
      })
    },
    // 2: a shelf of two photos, and a third.
    async () => {
      const scan = scans(FOUND(LIST.slice(0, 3)), FOUND(SHORT), FOUND([LIST[4]]))
      await withApp({ account: 'pro', ...plain, routes: scan.routes }, async (page) => {
        const more = async () => {
          const picker = page.waitForEvent('filechooser')
          await button(page, 'Add another photo').click()
          await (await picker).setFiles(await choose(page))
        }
        await scanMenuPhoto(page, 'shelf')
        await results(page, 3)
        await more()
        await results(page, 5)
        await later(600)
        const before = await seen(page)
        await away(page)
        await back(page)
        assert.deepEqual(await seen(page), before)
        await more()
        await results(page, 6)
      })
    },
    // 8: a wine added from a card. The rank reveal shows the Cellar tab.
    async () => {
      const scan = scans(FOUND(LIST, 28))
      await withApp({ account: 'pro', ...plain, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        await openResult(card(page, 'Syrah'))
        const add = card(page, 'Syrah').getByRole('button', { name: 'Add to cellar' })
        await add.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await later(500)
        const before = await seen(page)
        const form = page.locator('.wine-form-modal')
        await add.click()
        await form.waitFor()
        // Closed without saving.
        await form.getByRole('button', { name: /^(Close|Cancel)$/ }).first().click()
        const discard = page.getByRole('alertdialog').getByRole('button', { name: 'Discard' })
        if (await discard.waitFor({ timeout: 1000 }).then(() => true, () => false)) await discard.click()
        await form.waitFor({ state: 'detached' })
        await away(page)
        await back(page)
        assert.deepEqual(await seen(page), before, 'closing the form changes nothing')
        await add.click()
        await form.waitFor()
        // Renamed, so only the card it came from can know it.
        await page.getByPlaceholder('e.g. Barolo Riserva').fill('My own name for it')
        await page.locator('.wine-form-submit').click()
        await form.waitFor({ state: 'detached' })
        await page.locator('.rank-reveal-panel').getByRole('button').last().click()
        await page.locator('.rank-reveal-panel').waitFor({ state: 'detached' })
        // The cellar glides to the new wine first. A tap during it lands the next tab a little off, as on main.
        for (let still = 0, last = null; still < 6; ) {
          await later(100)
          const now = await page.locator('.content').evaluate((el) => el.scrollTop)
          still = now === last ? still + 1 : 0
          last = now
        }
        await back(page)
        const after = await seen(page)
        assert.equal(after.words, before.words.replace(/(Syrah[^]*?)Add to cellar/, '$1In your cellar'), 'only that card changed')
        assert.ok(Math.abs(after.at - before.at) < 20, `back at that card: ${before.at}, then ${after.at}`)
        assert.equal(await card(page, 'Syrah').getByRole('button', { name: 'In your cellar' }).isDisabled(), true)
        await shot(page, 'added', plain)
      })
    },
    // 3: saved to try, then marked as tried from the wishlist under another name. The second wine's type is unknown, so a form saves it.
    async () => {
      const scan = scans(FOUND([...LIST.slice(0, 2), wine('Quiet Lane Reserve', '$39')], 28))
      await withApp({ account: 'pro', ...plain, routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, 3)
        const form = page.locator('.wine-form-modal')
        for (const title of ['Plain Creek Pinot Noir', 'Quiet Lane Reserve']) {
          await openResult(card(page, title))
          await card(page, title).getByRole('button', { name: 'Save to try' }).click()
          if (title.startsWith('Quiet')) {
            await form.locator('.type-chips').getByText('Red', { exact: true }).click()
            await page.locator('.wine-form-submit').click()
            await form.waitFor({ state: 'detached' })
            await go(page, 'Add')
          }
          await card(page, title).getByRole('button', { name: 'Saved to try' }).waitFor()
          await card(page, title).getByRole('button', { name: 'Add to cellar' }).waitFor()
          await go(page, 'Cellar')
          await page.locator('.cellar-segment-btn').nth(1).click()
          await page.locator('.wishlist-card, li, article').filter({ hasText: title }).getByRole('button', { name: 'Mark as tried' }).last().evaluate((el) => el.click())
          await form.waitFor()
          await page.getByPlaceholder('e.g. Barolo Riserva').fill(`Mine, once on a list ${title.length}`)
          await saveWine(page)
          await back(page)
          assert.equal(await card(page, title).getByRole('button', { name: 'In your cellar' }).isDisabled(), true, title)
        }
        await openResult(card(page, 'Sancerre'))
        assert.equal(await card(page, 'Sancerre').getByRole('button', { name: 'Add to cellar' }).count(), 1, 'the others are as they were')
        await shot(page, 'marked-tried', plain)
      })
    },
    // 3: a wine of theirs, deleted since: the card no longer calls it theirs, and the order stays.
    async () => {
      const scan = scans(FOUND([...LIST.slice(0, 3), { name: 'Barolo Riserva', winery: 'Marchesi di Barolo', vintage: '2016', price: '$90' }], 28))
      await withApp({ account: 'pro', ...plain, theme: 'white', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, 4)
        const barolo = card(page, 'Barolo')
        await openResult(barolo)
        assert.match(await barolo.innerText(), /You rated it 9\.5\/10[^]*In your cellar/)
        const order = await page.locator('.menu-line').allInnerTexts()
        await go(page, 'Cellar')
        await deleteWine(page, 'Barolo Riserva')
        await back(page)
        const now = await barolo.innerText()
        assert.doesNotMatch(now, /In your cellar|Your score|you rated it/i)
        assert.equal(await barolo.getByRole('button', { name: 'Add to cellar' }).isEnabled(), true)
        assert.deepEqual(await page.locator('.menu-line').allInnerTexts(), order)
        await barolo.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await shot(page, 'deleted', { ...plain, theme: 'white' })
      })
    },
    // 1: a label scan has used one of the free scans since.
    async () => {
      const scan = scans(FOUND(LIST))
      await withApp({ account: 'guest', ...plain, routes: { ...scan.routes, 'POST /functions/v1/scan-label': LABEL } }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        const quota = page.locator('.menu-scan-quota')
        assert.match(await quota.innerText(), /^2 free AI scans left/)
        await later(500)
        const picker = page.waitForEvent('filechooser')
        // The results keep the frame on Menu: a label is one tap away.
        await page.locator('.finder-modes').getByText('Label').evaluate((el) => el.click())
        await page.getByRole('button', { name: 'Scan label' }).evaluate((el) => el.click())
        await (await picker).setFiles(await choose(page))
        await page.waitForFunction(() => document.querySelector('.wine-form-modal input[placeholder="e.g. Barolo Riserva"]')?.value === 'Label Wine')
        await saveWine(page)
        await back(page)
        assert.match(await quota.innerText(), /^1 free AI scan left/)
      })
    },
    // 1: Pro since the scan. The free count is over, and how many Pro scans are left isn't known yet.
    async () => {
      const scan = scans(FOUND(LIST, 0), FOUND(SHORT, 49))
      await withApp({ account: 'free', ...plain, store: true, routes: { ...scan.routes, 'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, body: '', headers: { 'content-range': '*/2' } }) } }, async (page) => {
        await page.waitForLoadState('networkidle')
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        await page.locator('.menu-results-note .link-btn').click()
        await page.locator('.pro-paywall button', { hasText: 'Restore' }).evaluate((el) => el.click())
        await openResult(page.locator('.menu-result').first())
        await page.locator('.menu-result').first().getByRole('button', { name: 'Save to try' }).waitFor()
        await page.locator('.pro-paywall').waitFor({ state: 'detached' })
        for (let trip = 0; trip < 2; trip++) {
          assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /scans? left/)
          await away(page)
          await back(page)
        }
        await page.locator('.content').evaluate((el) => { el.scrollTop = 0 })
        await shot(page, 'new-pro', plain)
        await scanMenuPhoto(page, 'menu')
        await results(page, SHORT.length)
        assert.match(await page.locator('.menu-scan-quota').innerText(), /^49 AI scans left this month/)
      })
    },
    // 10: signed out with results; then again with a scan still running.
    ...['results', 'running'].map((when) => async () => {
      const held = Promise.withResolvers()
      const scan = scans(when === 'running' ? held.promise : FOUND(LIST), FOUND(LIST))
      await withApp({ account: 'free', emailAccount: 'pro', ...plain, routes: { ...scan.routes, 'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, body: '', headers: { 'content-range': '*/0' } }) } }, async (page) => {
        await page.waitForLoadState('networkidle')
        await scanMenuPhoto(page, 'menu')
        if (when === 'results') await results(page, LIST.length)
        else while (scan.asked === 0) await later(50)
        await go(page, 'More')
        const settings = page.getByRole('button', { name: /^(Account )?[Ss]ettings/ })
        if (await settings.count()) await settings.first().click()
        await page.getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await fillEmail(page)
        await submit(page)
        await page.locator('.auth-choices, .auth-form').waitFor({ state: 'detached' })
        assert.equal(await savedUser(page), SECOND_USER_ID)
        await go(page, 'Add')
        await empty(page, `${when}: the next person`)
        held.resolve(FOUND(LIST))
        await later(1000)
        await empty(page, `${when}: a late answer`)
        assert.equal(scan.asked, 1)
      })
    }),
    // 10: a guest who saves their account is the same person.
    async () => {
      const scan = scans(FOUND(LIST))
      await withApp({ account: 'guest', emailAccount: 'pro', size: '375x667', phone: 'ios', routes: scan.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        const list = await page.locator('.menu-results').innerText()
        await tab(page, 'Social')
        await page.getByRole('button', { name: /Save (your|my) account/ }).first().click()
        await page.getByRole('button', { name: 'Continue with Google' }).click()
        await later(600)
        await finishSignIn(page)
        await page.getByRole('dialog', { name: 'Save your account' }).waitFor({ state: 'detached' })
        await later(1000)
        assert.equal(await savedUser(page), USER_ID)
        await tab(page, 'Add')
        await results(page, LIST.length)
        assert.equal(await page.locator('.menu-results').innerText(), list)
      })
    },
    // 11: the cellar, or the quiz answers, come while another tab shows.
    ...['cellar', 'quiz'].map((late) => async () => {
      const held = Promise.withResolvers()
      let holding = false
      const scan = scans(FOUND(LIST, 28))
      const routes = {
        ...scan.routes,
        'GET /rest/v1/wines': () => (late !== 'cellar' ? { status: 200, body: [] } : holding ? held.promise.then(() => undefined) : { status: 200, body: [] }),
        'GET /rest/v1/profiles': (request) => {
          if (request.url.searchParams.get('select') !== 'taste_prior') return undefined
          const quiz = { status: 200, body: { taste_prior: QUIZ } }
          return late === 'quiz' && holding ? held.promise.then(() => quiz) : late === 'quiz' ? { status: 200, body: { taste_prior: null } } : quiz
        },
      }
      await withApp({ account: 'pro', ...plain, routes }, async (page) => {
        await page.evaluate(() => Object.keys(localStorage).filter((key) => /cellar/i.test(key)).forEach((key) => localStorage.removeItem(key)))
        holding = true
        await page.reload()
        await scanMenuPhoto(page, 'menu')
        await results(page, LIST.length)
        const before = await page.locator('.menu-line').allInnerTexts()
        assert.equal(await page.locator('.menu-score').count() > 0, late === 'cellar', 'ranked by the quiz, or not at all')
        await away(page)
        held.resolve()
        await later(1500)
        await back(page)
        if (late === 'cellar') {
          await page.locator('.floating-offer').getByRole('button', { name: 'Update list' }).waitFor()
          assert.deepEqual(await page.locator('.menu-line').allInnerTexts(), before, 'nothing moved by itself')
        } else {
          await page.locator('.menu-score').first().waitFor()
          assert.match((await page.locator('.menu-line').allInnerTexts())[0], /Malbec/)
        }
        assert.equal(scan.asked, 1)
      })
    }),
  ]
  const total = run.length
  const work = async () => {
    for (let next; (next = run.shift()); ) {
      const which = total - run.length
      await next().catch((error) => { throw new Error(`walk ${which}: ${error.stack}`) })
    }
  }
  await Promise.all([work(), work(), work(), work()])
}
