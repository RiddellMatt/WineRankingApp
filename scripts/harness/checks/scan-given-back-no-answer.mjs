import assert from 'node:assert/strict'
import { cardFaults, KEPT, later, looks, scanCard, scanCounter, scanMenuPhoto, scansShown, withApp } from '../check-helpers.mjs'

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
        await later(400)
        await formCard(page).scrollIntoViewIfNeeded()
        assert.deepEqual(await cardFaults(formCard(page)), [], where)
        await shot(page, 'label', look)
        assert.equal(server.left(), 2, where)
      })
    }),

    // 3, 5: a label the app fails on, and an answer without one: today's words, and the scan is back.
    ...[{ label: { ...LABEL, varietal: 7 } }, {}].map((body) => async () => {
      const where = JSON.stringify(body)
      const server = scanCounter({ allowance: 2, used: 1, answer: (n, remaining) => ({ ...(n === 1 ? body : { label: LABEL }), remaining }) })
      await withApp({ account: 'guest', routes: server.routes }, async (page) => {
        await scanLabelPhoto(page)
        const failed = page.locator('.scan-summary-error')
        await failed.getByText("Couldn't read that photo. Try again in a moment.").waitFor()
        assert.deepEqual([server.left(), server.asked.length], [1, 1], where)
        await failed.getByRole('button').click()
        await page.getByText(/from AI label scan\.|nothing to add/).waitFor()
        assert.equal(server.scans, 2, `${where}: an AI scan again`)
      })
    }),
  ]
  const next = async () => {
    for (let one; (one = cases.shift()); ) await one()
  }
  await Promise.all([next(), next(), next()])
}
