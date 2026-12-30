import assert from 'node:assert/strict'
import { cardFaults, CHECKING, comeBack, KEPT, later, looks, NONE_LEFT, scanCard, scanCounter, scanMenuPhoto, scansShown, withApp } from '../check-helpers.mjs'

export const name = "scan: one that got no answer, and a label the app couldn't fill in, are given back, now or once the connection returns (#957)"

const wines = (_, remaining) => ({ wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining })
const LABEL = { name: 'Hill House', winery: 'Hill Estate', vintage: null, varietal: null, region: null, type: null, uncertain: [] }
const openAdd = (page) => page.locator('.tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'Add' }).first().evaluate((each) => each.click())
const formCard = (page) => page.locator('.scan-box .scan-failed-card')
const untilAsked = async (server, times) => {
  for (let n = 0; n < 200 && server.asked.length < times; n++) await later(50)
  assert.equal(server.asked.length, times)
}
/** Opens the wine form and scans a label in it. */
async function scanLabelPhoto(page) {
  await openAdd(page)
  await page.getByRole('button', { name: 'Type it in' }).click()
  await page.locator('.scan-box').waitFor()
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 500 })
    canvas.getContext('2d').fillRect(0, 0, 400, 500)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator('.scan-box input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}
const shot = async (page, what, look) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/957-${what}-${Object.values(look).join('-')}.png` })
}

const words = (page) => formCard(page).locator('p').allInnerTexts()
const labels = (page) => formCard(page).locator('button').allInnerTexts()
const button = (page, label) => formCard(page).getByRole('button', { name: label, exact: true })
const FINE = 'Your photo was fine. Something went wrong in the app.'
const OURS = "Couldn't fill in the details"
const DOWN = { status: 500, body: { message: 'down' } }
/** As it opens, without a scroll: nothing cut off, and its first button wholly above the pinned "Add to cellar". At the usual text size, all of them. */
async function inReach(page, look, where) {
  await later(900)
  assert.deepEqual(await cardFaults(formCard(page)), [], where)
  const form = await page.locator('.wine-form-body').boundingBox()
  const all = await formCard(page).getByRole('button').all()
  for (const each of look.textScale > 100 ? all.slice(0, 1) : all) {
    const box = await each.boundingBox()
    assert.ok(box.y >= form.y && box.y + box.height <= form.y + form.height, `${where}: ${await each.innerText()} is at ${box.y}-${box.y + box.height}, the form shows ${form.y}-${form.y + form.height}`)
  }
}

export const check = async () => {
  const cases = [
    // 4: the signal goes while the scan is out. It comes back in the open app, or after a restart.
    ...['menu', 'shelf', 'label'].flatMap((mode) => ['open', 'restarted'].map((app) => async () => {
      const where = `${mode}, ${app}`
      let page
      const server = scanCounter({
        allowance: 2,
        answer: () => page.context().setOffline(true).then(() => null),
      })
      await withApp({ account: 'guest', routes: server.routes }, async (opened) => {
        page = opened
        await (mode === 'label' ? scanLabelPhoto(page) : scanMenuPhoto(page, mode))
        const card = mode === 'label' ? formCard(page) : scanCard(page)
        await card.getByText("You're offline").waitFor()
        assert.deepEqual([await card.getByText(KEPT).count(), server.asked.length, server.left()], [0, 0, 1], `${where}: offline`)
        if (app === 'restarted') await page.goto('about:blank')
        await page.context().setOffline(false)
        if (app === 'restarted') {
          await page.goBack()
          await page.locator('.wine-list').first().waitFor()
        }
        await untilAsked(server, 1)
        await later(500)
        assert.deepEqual([server.left(), server.scans], [2, 1], `${where}: given back, without a second scan`)
        if (app === 'restarted') await openAdd(page)
        if (app === 'restarted' || mode !== 'label') assert.equal(await scansShown(page), 2, where)
        assert.equal(await page.locator('.toast').count(), 0, `${where}: quietly`)
      })
    })),

    // The request is lost while the phone still has signal, or a gateway answers: given back at once.
    ...[
      ['lost', () => null, "Couldn't connect"],
      ['gateway', () => ({ status: 504, headers: { 'content-type': 'text/html' }, body: '<html></html>' }), "The scan didn't go through"],
    ].flatMap(([what, answer, title]) => ['menu', 'shelf'].map((mode) => async () => {
      const server = scanCounter({ allowance: 2, used: 1, answer: (n, remaining) => (n === 1 ? answer() : wines(n, remaining)) })
      await withApp({ account: 'guest', routes: server.routes }, async (page) => {
        await scanMenuPhoto(page, mode)
        await scanCard(page).getByText(title).waitFor()
        assert.deepEqual([await scanCard(page).getByText(KEPT).count(), await scansShown(page), server.left()], [1, 1, 1], `${what}, ${mode}`)
        await scanCard(page).getByRole('button', { name: 'Try again' }).click()
        await page.locator('.menu-result').first().waitFor()
        assert.equal(server.scans, 2)
      })
    })),

    // The label form's network card says it too.
    ...looks.map((look) => async () => {
      const where = `label, ${Object.values(look).join(' ')}`
      const server = scanCounter({ allowance: 2, answer: () => null })
      await withApp({ account: 'guest', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        await formCard(page).getByText(KEPT).waitFor()
        await inReach(page, look, where)
        await shot(page, 'label', look)
        assert.equal(server.left(), 2, where)
      })
    }),

    // 3, 5: a label the app fails on, and an answer without one: the fault is ours, and the scan is back.
    ...looks.flatMap((look) => [{ label: { ...LABEL, varietal: 7 } }, {}].map((body) => async () => {
      const where = `${JSON.stringify(body)}, ${Object.values(look).join(' ')}`
      const server = scanCounter({ allowance: 2, used: 1, answer: (n, remaining) => ({ ...(n === 1 ? body : { label: LABEL }), remaining }) })
      await withApp({ account: 'guest', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        await formCard(page).waitFor()
        assert.deepEqual([await words(page), await labels(page)], [[OURS, `${FINE} Try again in a moment.`, KEPT], ['Try again']], where)
        assert.deepEqual([server.left(), server.asked.length], [1, 1], where)
        await inReach(page, look, where)
        await shot(page, 'label-ours', look)
        await button(page, 'Try again').click()
        await page.getByText(/from AI label scan\.|nothing to add/).waitFor()
        assert.equal(server.scans, 2, `${where}: an AI scan again`)
      })
    })),

    // None left: not answered yet, then no give-back. "Use basic scan", never a "Try again" that would be one.
    ...looks.map((look) => async () => {
      const where = `label, none left, ${Object.values(look).join(' ')}`
      const server = scanCounter({ allowance: 2, used: 1, cap: 0, answer: (_, remaining) => ({ remaining }), asks: (n) => (n === 1 ? DOWN : undefined) })
      await withApp({ account: 'guest', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        await formCard(page).waitFor()
        assert.deepEqual([await words(page), await labels(page)], [[OURS, FINE, CHECKING], ['Use basic scan']], where)
        await inReach(page, look, where)
        await shot(page, 'label-checking', look)
        await comeBack(page)
        await formCard(page).getByText(NONE_LEFT).waitFor()
        assert.deepEqual([await words(page), await labels(page)], [[OURS, FINE, NONE_LEFT], ['Use basic scan']], where)
        await inReach(page, look, where)
        await shot(page, 'label-out', look)
        await button(page, 'Use basic scan').click()
        await page.locator('.scan-box').getByText(/Basic scan on this phone|Couldn't read that label|nothing to add/).waitFor({ timeout: 60_000 })
        assert.equal(server.scans, 1, `${where}: read here`)
      })
    }),

    // The same when no answer came, or a gateway's.
    ...[
      [() => null, "Couldn't connect", 'AI label scans need a connection. A basic scan reads the label on this phone instead.'],
      [() => ({ status: 504, headers: { 'content-type': 'text/html' }, body: '<html></html>' })],
    ].map(([answer, ...said]) => async () => {
      const server = scanCounter({ allowance: 2, used: 1, cap: 0, answer })
      await withApp({ account: 'guest', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        const box = page.locator('.scan-box .scan-failed-card, .scan-box .scan-summary-error')
        await box.waitFor()
        assert.deepEqual(await box.locator('p').allInnerTexts(), said.length ? [...said, NONE_LEFT] : [`Couldn't read that photo. ${NONE_LEFT}`])
        assert.deepEqual((await box.locator('button').allInnerTexts()).map((label) => label.trim()), ['Use basic scan', ...(said.length ? ['Try another photo'] : [])])
      })
    }),

    // The give-back isn't answered, so this phone still counts the scan, and "Try again" is refused: it says so, and reads nothing by itself.
    ...looks.map((look) => async () => {
      const where = `label, refused, ${Object.values(look).join(' ')}`
      let down = true
      const server = scanCounter({
        allowance: 2, used: 1, asks: () => (down ? DOWN : undefined),
        answer: (n, remaining) => {
          if (n !== 2) return n === 1 ? null : { label: LABEL, remaining }
          server.rows.pop()
          return { status: 403, body: { error: "You've used your free AI scans.", code: 'pro_required', remaining: 0 } }
        },
      })
      await withApp({ account: 'guest', ...look, tabBar: 'ios', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        await button(page, 'Try again').click()
        await formCard(page).getByText('No free AI scans left').waitFor()
        assert.deepEqual([await words(page), await labels(page)], [['No free AI scans left', 'A basic scan reads the label on this phone instead.', CHECKING], ['Use basic scan']], where)
        await inReach(page, look, where)
        await shot(page, 'label-refused', look)
        down = false
        await comeBack(page)
        await button(page, 'Try again').waitFor()
        assert.deepEqual([(await words(page))[0], await labels(page)], ['Ready to scan again', ['Try again', 'Use basic scan']], where)
        await inReach(page, look, where)
        await shot(page, 'label-again', look)
        await button(page, 'Try again').click()
        await page.getByText(/from AI label scan\.|nothing to add/).waitFor()
      })
    }),
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next()])
}
