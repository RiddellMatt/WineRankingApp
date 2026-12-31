import assert from 'node:assert/strict'
import { assertClearOfTabBar, pageErrors } from '../index.mjs'
import { cardFaults, CHECKING, comeBack, failNextList, KEPT, later, looks, NONE_LEFT, scanCard, scanCounter, scanMenuPhoto, scansShown, withApp } from '../check-helpers.mjs'

export const name = "scan: one the app couldn't show doesn't use up a free scan, and with none left the card offers what still works (#957)"

const LIST = [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }, { name: 'Orchard Bend Malbec', vintage: '2020', price: '$39' }]
const wines = (_, remaining) => ({ wines: LIST, remaining })
const FINE = 'Your photo was fine. Something went wrong in the app.'
const labels = (page) => scanCard(page).locator('button').allInnerTexts()
const words = (page) => scanCard(page).locator('p').allInnerTexts()
const button = (page, label) => scanCard(page).getByRole('button', { name: label, exact: true })
const sheet = (page) => page.locator('.pro-paywall')
const openAdd = (page) => page.locator('.tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'Add' }).first().evaluate((each) => each.click())
const shot = async (page, what, look) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/957-${what}-${Object.values(look).join('-')}.png` })
}
/** Nothing cut off, and every button in reach above the tab bar. */
async function looksRight(page, look, where) {
  const all = await scanCard(page).getByRole('button').all()
  if (look.textScale > 100) await all.at(-1).scrollIntoViewIfNeeded()
  assert.deepEqual(await cardFaults(scanCard(page)), [], where)
  for (const each of all) await assertClearOfTabBar(each)
}

export const check = async () => {
  const cases = [
    // 1, 2, 12: an app failure, and an answer that is no list (5). The last free scan of a guest, and one of several.
    ...looks.flatMap((look) => ['menu', 'shelf'].map((mode) => async () => {
      const account = look.theme === 'red' ? 'guest' : 'free'
      const left = account === 'guest' ? 1 : 3
      const readable = look.size === '375x667'
      const where = `${account}, ${mode}, ${readable ? 'app failure' : 'no list'}, ${Object.values(look).join(' ')}`
      const allowance = account === 'guest' ? 2 : 5
      const server = scanCounter({ allowance, used: allowance - left, answer: (n, remaining) => (readable || n > 1 ? wines(n, remaining) : { remaining }) })
      await withApp({ account, ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        if (readable) await failNextList(page)
        await scanMenuPhoto(page, mode)
        await scanCard(page).waitFor()
        await later(600)
        assert.deepEqual(await words(page), ["Couldn't show your wines", `${FINE} Try again in a moment.`, KEPT], where)
        assert.deepEqual(await labels(page), ['Try again'], where)
        assert.deepEqual([await scansShown(page), server.left(), server.asked.length], [left, left, 1], `${where}: shown, on the server, asked`)
        await looksRight(page, look, where)
        await shot(page, `kept-${mode}`, look)
        if (look.textScale === 100) {
          await button(page, 'Try again').click()
          await page.locator('.menu-result').first().waitFor()
          assert.deepEqual([server.scans, await sheet(page).count()], [2, 0], `${where}: the photo was sent again`)
          assert.equal(await page.getByText('Basic scan, read on this phone.').count(), 0, where)
        }
        const after = server.left()
        await page.reload()
        await page.locator('.wine-list').first().waitFor()
        await openAdd(page)
        // With none left there is no count to show.
        if (after > 0) assert.equal(await scansShown(page), after, `${where}: after a restart`)
        assert.deepEqual(pageErrors(page), [], where)
      })
    })),

    // 7, 10, 12: at the cap, with no scan left.
    ...looks.flatMap((look) => ['menu', 'shelf'].map((mode) => async () => {
      const where = `at the cap, ${mode}, ${Object.values(look).join(' ')}`
      const server = scanCounter({ used: 4, cap: 0, answer: wines })
      await withApp({ account: 'free', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, mode)
        await scanCard(page).waitFor()
        await later(600)
        assert.deepEqual(await words(page), ["Couldn't show your wines", FINE, NONE_LEFT], where)
        assert.deepEqual(await labels(page), mode === 'menu' ? ['Use basic scan', 'Go Pro'] : ['Go Pro'], where)
        assert.equal(await sheet(page).count(), 0, `${where}: no sheet by itself`)
        assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /\d free AI scans? left|for more AI menu/, where)
        await looksRight(page, look, where)
        await shot(page, `out-${mode}`, look)
        await button(page, 'Go Pro').click()
        await sheet(page).getByRole('button', { name: 'Close' }).click()
        await sheet(page).waitFor({ state: 'detached' })
        if (mode === 'menu' && look.textScale === 100) {
          await button(page, 'Use basic scan').click()
          await page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
          assert.equal(await page.locator('.menu-scan-note').filter({ hasText: 'Basic scan' }).innerText(), 'Basic scan, read on this phone.', where)
        }
        assert.deepEqual([server.scans, server.asked.length], [1, 1], `${where}: nothing more was sent`)
      })
    })),

    // The last scan, not answered yet: the card says it is being checked, until the answer comes.
    ...looks.flatMap((look) => ['menu', 'shelf'].map((mode) => async () => {
      const where = `not answered yet, ${mode}, ${Object.values(look).join(' ')}`
      const back = look.theme === 'red'
      const held = Promise.withResolvers()
      const server = scanCounter({ used: 4, cap: back ? 5 : 0, answer: wines, asks: (n) => (n === 1 ? { status: 500, body: { message: 'down' } } : n === 2 ? held.promise : undefined) })
      await withApp({ account: 'free', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, mode)
        await scanCard(page).waitFor()
        await comeBack(page)
        await later(600)
        assert.deepEqual(await words(page), ["Couldn't show your wines", FINE, CHECKING], where)
        assert.deepEqual(await labels(page), mode === 'menu' ? ['Use basic scan', 'Go Pro'] : ['Go Pro'], where)
        await looksRight(page, look, where)
        await shot(page, `checking-${mode}`, look)
        // What the server would have answered at once.
        if (back) server.rows[0].counted = false
        held.resolve({ status: 200, body: back ? '"returned"' : '"cap"', headers: { 'content-type': 'application/json' } })
        await scanCard(page).getByText(CHECKING).waitFor({ state: 'detached' })
        assert.deepEqual(await words(page), ["Couldn't show your wines", ...(back ? [`${FINE} Try again in a moment.`] : [FINE, NONE_LEFT])], where)
        if (back) assert.deepEqual([await labels(page), await scansShown(page)], [['Try again'], 1], where)
      })
    })),

    // The answer and the give-back are both lost, so Try again is refused. Once the scan is back, the card no longer says none are left.
    ...looks.flatMap((look) => ['menu', 'shelf'].map((mode) => async () => {
      const where = `refused, then given back, ${mode}, ${Object.values(look).join(' ')}`
      let down = true
      const server = scanCounter({
        used: 4,
        answer: (n, remaining) => {
          if (n !== 2) return n === 1 ? null : wines(n, remaining)
          server.rows.pop()
          return { status: 403, body: { error: "You've used your free AI scans.", code: 'pro_required', remaining: 0 } }
        },
        asks: () => (down ? { status: 500, body: { message: 'down' } } : undefined),
      })
      await withApp({ account: 'free', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, mode)
        await scanCard(page).getByText("Couldn't connect").waitFor()
        await button(page, 'Try again').click()
        await scanCard(page).getByText('No free AI scans left').waitFor()
        await sheet(page).getByRole('button', { name: 'Close' }).click()
        await sheet(page).waitFor({ state: 'detached' })
        assert.deepEqual(await words(page), ['No free AI scans left', "You've used your free AI scans.", CHECKING], where)
        await looksRight(page, look, where)
        await shot(page, `refused-${mode}`, look)
        down = false
        await comeBack(page)
        await button(page, 'Try again').waitFor()
        assert.deepEqual(await words(page), ['Ready to scan again', 'Your photo is still here. Tap Try again to scan it with AI.'], where)
        assert.deepEqual([await scansShown(page), await labels(page)], [1, mode === 'menu' ? ['Try again', 'Use basic scan'] : ['Try again']], where)
        await looksRight(page, look, where)
        await shot(page, `again-${mode}`, look)
        await button(page, 'Try again').click()
        await page.locator('.menu-result').first().waitFor()
      })
    })),

    // Opened with a give-back waiting and a slow server: no number until the real one is known.
    async () => {
      const held = Promise.withResolvers()
      const server = scanCounter({ allowance: 2, used: 1, answer: wines, asks: (n) => (n === 1 ? { status: 500, body: { message: 'down' } } : held.promise) })
      await withApp({ account: 'guest', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        await page.reload()
        await page.locator('.wine-list').first().waitFor()
        await openAdd(page)
        await page.locator('.menu-scan').waitFor()
        while (server.asked.length < 2) await later(50)
        for (let n = 0; n < 10; n++, await later(200)) assert.doesNotMatch(await page.locator('main, #root').first().innerText(), /\d free AI scan/, 'a number before the count is known')
        server.rows[0].counted = false
        held.resolve({ status: 200, body: '"returned"', headers: { 'content-type': 'application/json' } })
        await page.getByText('1 free AI scan left').waitFor()
      })
    },

    // The server can't be asked: no promise. Coming back to the app asks again, and Try again returns.
    ...['menu', 'shelf'].map((mode) => async () => {
      const server = scanCounter({ used: 4, answer: wines, asks: (n) => (n === 1 ? { status: 500, body: { message: 'down' } } : undefined) })
      await withApp({ account: 'free', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, mode)
        await scanCard(page).waitFor()
        assert.deepEqual([await scanCard(page).getByText(KEPT).count(), (await labels(page)).includes('Try again')], [0, false], mode)
        await comeBack(page)
        await button(page, 'Try again').waitFor()
        assert.deepEqual([await labels(page), await scansShown(page), await page.locator('.toast').count()], [['Try again'], 1, 0], mode)
        await button(page, 'Try again').click()
        await page.locator('.menu-result').first().waitFor()
        assert.equal(server.scans, 2, mode)
      })
    }),

    // The same, and a new photo instead: the scan is given back first, so this one is an AI scan too.
    async () => {
      const server = scanCounter({ used: 4, answer: wines, asks: (n) => (n === 1 ? { status: 500, body: { message: 'down' } } : undefined) })
      await withApp({ account: 'free', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        await scanMenuPhoto(page, 'menu')
        await page.locator('.menu-result').first().waitFor()
        assert.deepEqual([server.scans, server.asked.length, await page.getByText('Basic scan').count()], [2, 2, 0])
      })
    },

    // A database without return_scan, and functions that store no id: as before, with no promise.
    ...[{ status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } }, { status: 200, body: '"none"', headers: { 'content-type': 'application/json' } }].map((asks) => async () => {
      const server = scanCounter({ answer: wines, asks: () => asks })
      await withApp({ account: 'free', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        assert.deepEqual([await scanCard(page).getByText(KEPT).count(), await labels(page), await scansShown(page)], [0, ['Try again'], 4])
        await button(page, 'Try again').click()
        await page.locator('.menu-result').first().waitFor()
        assert.equal(server.scans, 2)
      })
    }),

    // 11: Pro, a photo with no wines, a server error and Cancel ask for nothing.
    async () => {
      const server = scanCounter({ answer: wines })
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        await failNextList(page)
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).waitFor()
        assert.deepEqual([await words(page), await labels(page), server.asked], [["Couldn't show your wines", `${FINE} Try again in a moment.`], ['Try again'], []])
      })
    },
    ...[{ wines: [], remaining: 5 }, { status: 502, body: { error: 'busy', code: 'upstream_error' } }].map((answer) => async () => {
      const server = scanCounter({ answer: () => answer })
      await withApp({ account: 'free', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await scanCard(page).getByText(KEPT).waitFor()
        assert.deepEqual(server.asked, [])
      })
    }),
    async () => {
      const held = Promise.withResolvers()
      const server = scanCounter({ answer: () => held.promise })
      await withApp({ account: 'free', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        while (server.scans === 0) await later(50)
        await page.getByRole('button', { name: 'Cancel' }).click()
        held.resolve(null)
        await later(1000)
        await comeBack(page)
        await later(500)
        assert.deepEqual([server.asked, await scanCard(page).count()], [[], 0])
      })
    },
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next()])
}
