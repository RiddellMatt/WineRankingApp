import assert from 'node:assert/strict'
import { assertClearOfTabBar, pageErrors } from '../index.mjs'
import { cardFaults, formCard, inReach, KEPT, later, looks, NONE_LEFT, scanCard, scanCounter, scanLabelPhoto, scanMenuPhoto, withApp } from '../check-helpers.mjs'

export const name = 'scan: when our server fails the card says so, not the photo, and with no free scan left no card offers a "Try again" that is a basic scan (#1011, #1008)'

const all = [...looks, ...['red', 'white'].map((theme) => ({ size: '430x932', theme, textScale: 150 }))]
const kinds = ['label', 'menu', 'shelf']
const WENT_WRONG = "The scan didn't go through"
const OURS = 'Something went wrong on our side.'
const AGAIN = `${OURS} Try again in a moment.`
const OUT = { label: ['Use basic scan'], menu: ['Use basic scan', 'Go Pro'], shelf: ['Go Pro'] }
const BUSY = { status: 502, body: { error: "Couldn't read that photo. Try again.", code: 'scan_failed' } }
const GATEWAY = { status: 504, headers: { 'content-type': 'text/html' }, body: '<html></html>' }
const DOWN = { status: 500, body: { message: 'down' } }

/** The free account's cellar is full, so its form has no label scan: a label is scanned as a guest, who has two scans. */
const account = (kind) => (kind === 'label' ? 'guest' : 'free')
const allowance = (kind) => (kind === 'label' ? 2 : 5)
const cardOf = (page, kind) => (kind === 'label' ? formCard(page) : scanCard(page))
const scan = (page, kind) => (kind === 'label' ? scanLabelPhoto(page) : scanMenuPhoto(page, kind))
const says = async (page, kind) => {
  await cardOf(page, kind).waitFor()
  await later(600)
  return [await cardOf(page, kind).locator('p').allInnerTexts(), (await cardOf(page, kind).locator('button').allInnerTexts()).map((label) => label.trim())]
}
/** The app is put away and opened again, which reads the count afresh. */
const leaveAndComeBack = (page) => page.evaluate(async () => {
  let state = 'hidden'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  const say = () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  say()
  await new Promise((resolve) => setTimeout(resolve, 400))
  state = 'visible'
  say()
})
const button = (page, kind, label) => cardOf(page, kind).getByRole('button', { name: label, exact: true })
/** Nothing cut off, and every button in reach. */
async function looksRight(page, kind, look, where) {
  if (kind === 'label') return inReach(page, look, where)
  const buttons = await scanCard(page).getByRole('button').all()
  if (look.textScale > 100) await buttons.at(-1).scrollIntoViewIfNeeded()
  assert.deepEqual(await cardFaults(scanCard(page)), [], where)
  for (const each of buttons) await assertClearOfTabBar(each)
}
const shot = async (page, what, look) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/1011-${what}-${Object.values(look).join('-')}.png` })
}

export const check = async () => {
  const cases = [
    // An error from our server, or from a gateway whose scan is given back: ours, and no scan used. The next try works.
    ...all.flatMap((look) => kinds.map((kind) => async () => {
      const answer = look.theme === 'red' ? GATEWAY : BUSY
      // The AI's own failure may be the photo's doing, so another one is offered too.
      const buttons = answer === BUSY ? ['Try another photo', 'Try again'] : ['Try again']
      const where = `failed, ${kind}, ${Object.values(look).join(' ')}`
      const server = scanCounter({
        allowance: allowance(kind),
        answer: () => {
          // Our server releases the scan before it answers; a gateway's is given back when asked.
          if (answer === BUSY) server.rows.at(-1).counted = false
          return answer
        },
      })
      await withApp({ account: account(kind), ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scan(page, kind)
        assert.deepEqual(await says(page, kind), [[WENT_WRONG, AGAIN, KEPT], buttons], where)
        await looksRight(page, kind, look, where)
        await shot(page, `failed-${kind}`, look)
        await button(page, kind, 'Try again').click()
        while (server.scans < 2) await later(50)
        assert.deepEqual(await says(page, kind), [[WENT_WRONG, AGAIN, KEPT], buttons], `${where}: sent again`)
        assert.deepEqual(pageErrors(page), [], where)
      })
    })),

    // The last free scan is used up by it: what works now, by its name.
    ...all.flatMap((look) => kinds.flatMap((kind) => [
      ['gateway', () => GATEWAY, [WENT_WRONG, OURS, NONE_LEFT]],
      ...(kind === 'label' ? [] : [['lost', () => null, ["Couldn't connect", kind === 'menu' ? 'AI menu scans need a connection. A basic scan reads the menu on this phone instead.' : 'Shelf scans need a connection.', NONE_LEFT]]]),
    ].map(([what, answer, words]) => async () => {
      const where = `none left, ${what}, ${kind}, ${Object.values(look).join(' ')}`
      const server = scanCounter({ allowance: allowance(kind), used: allowance(kind) - 1, cap: 0, answer })
      await withApp({ account: account(kind), ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scan(page, kind)
        assert.deepEqual(await says(page, kind), [words, OUT[kind]], where)
        await looksRight(page, kind, look, where)
        await shot(page, `out-${what}-${kind}`, look)
        if (look.textScale > 100) return
        if (kind === 'shelf') {
          await button(page, kind, 'Go Pro').click()
          await page.locator('.pro-paywall').waitFor()
        } else {
          await button(page, kind, 'Use basic scan').click()
          if (kind === 'menu') {
            await page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
            assert.equal(await page.locator('.menu-scan-note').filter({ hasText: 'Basic scan' }).innerText(), 'Basic scan, read on this phone.', where)
          } else await page.locator('.scan-box').getByText(/Basic scan on this phone|Couldn't read that label|nothing to add/).waitFor({ timeout: 60_000 })
        }
        assert.equal(server.scans, 1, `${where}: nothing more was sent`)
      })
    }))),

    // The card still offers "Try again", and the tap finds out that the scan stays counted: it says so, and reads nothing by itself.
    ...kinds.map((kind) => async () => {
      const where = `gone since, ${kind}`
      const server = scanCounter({ allowance: allowance(kind), used: allowance(kind) - 1, cap: 0, answer: () => null, asks: (n) => (n === 1 ? DOWN : undefined) })
      await withApp({ account: account(kind), routes: server.routes }, async (page) => {
        await scan(page, kind)
        assert.ok((await says(page, kind))[1].includes('Try again'), where)
        await button(page, kind, 'Try again').click()
        await cardOf(page, kind).getByText('No free AI scans left').waitFor()
        assert.deepEqual((await says(page, kind))[1], OUT[kind], where)
        assert.deepEqual([server.scans, await page.locator('.menu-result').count()], [1, 0], where)
      })
    }),

    // Away and back while the last free scan runs: the count read then includes the scan the server
    // is holding. It fails and is released, and the card must not say none are left.
    ...kinds.map((kind) => async () => {
      const where = `left and came back, ${kind}`
      let reads = 0
      const server = scanCounter({
        allowance: allowance(kind),
        used: allowance(kind) - 1,
        answer: () => later(4000).then(() => {
          server.rows.at(-1).counted = false
          return BUSY
        }),
      })
      const count = server.routes['HEAD /rest/v1/menu_scan_usage']
      server.routes['HEAD /rest/v1/menu_scan_usage'] = (request) => {
        if (server.rows.some((row) => row.counted)) reads++
        return count(request)
      }
      await withApp({ account: account(kind), routes: server.routes }, async (page) => {
        await scan(page, kind)
        while (!server.scans) await later(50)
        await later(300)
        await leaveAndComeBack(page)
        while (!reads) await later(50)
        const [words, buttons] = await says(page, kind)
        assert.deepEqual([words, buttons.includes('Try again'), server.left()], [[WENT_WRONG, AGAIN, KEPT], true, 1], where)
      })
    }),

    // A file that is no photo: about the photo, on this phone, with nothing sent.
    ...kinds.map((kind) => async () => {
      const server = scanCounter({ allowance: allowance(kind), answer: () => null })
      await withApp({ account: account(kind), routes: server.routes }, async (page) => {
        await page.evaluate(() => { window.createImageBitmap = () => Promise.reject(new Error('forced by the check')) })
        await scan(page, kind)
        assert.deepEqual(await says(page, kind), [["Couldn't read that photo", 'Something went wrong on this phone. It may not be the photo, so you can pick the same one again.', KEPT], ['Try another photo']], kind)
        assert.deepEqual([server.scans, server.asked.length, server.left()], [0, 0, allowance(kind)], kind)
      })
    }),

    // No signal before the photo is sent: every kind says that no scan was used.
    ...kinds.map((kind) => async () => {
      const server = scanCounter({ allowance: allowance(kind), answer: () => null })
      await withApp({ account: account(kind), routes: server.routes }, async (page) => {
        await page.locator('.wine-list').first().waitFor()
        await page.context().setOffline(true)
        await scan(page, kind)
        const [words] = await says(page, kind)
        assert.deepEqual([words[0], words.at(-1), server.scans], ["You're offline", KEPT, 0], kind)
      })
    }),
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next(), next()])
}
