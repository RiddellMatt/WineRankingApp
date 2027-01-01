import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { later, looks, withApp } from '../check-helpers.mjs'

export const name = 'The scan overlay with a white photo: its words and Cancel are readable in White and Red, Cancel also hovered and pressed, with an outline that shows; it still stops the scan (#795, #804)'

const ENOUGH = 4.5
const OUTLINE = 3
const overlay = (page) => page.locator('.scan-pour-overlay')
const scans = {
  menu: {
    route: 'POST /functions/v1/scan-menu',
    answer: { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 29 },
    input: '.menu-scan input[type=file]',
    result: '.menu-result, .scan-failed-card',
    open: async (page) => {
      await page.locator('[aria-label="Tab bar"] button').filter({ hasText: 'Add' }).click()
      await page.locator('.menu-scan').waitFor()
    },
  },
  label: {
    route: 'POST /functions/v1/scan-label',
    answer: { label: { name: 'Plain Creek Pinot Noir', winery: 'Plain Creek', vintage: 2021, type: 'Red', uncertain: [] }, remaining: 28 },
    input: '.scan-box input[type=file]',
    result: '.scan-summary',
    open: (page) => page.getByRole('button', { name: 'Type it in' }).click(),
  },
}

/** An all-white photo: the lightest thing the overlay can have on it. */
async function pickWhitePhoto(page, input) {
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 1200 })
    const draw = canvas.getContext('2d')
    draw.fillStyle = '#fff'
    draw.fillRect(0, 0, 900, 1200)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator(input).first().setInputFiles({ name: 'white.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}

/** The lowest contrast between a colour and any pixel drawn in this part of the screen. */
async function lowest(page, clip, color) {
  const png = await page.screenshot({ clip })
  return page.evaluate(async ([data, text]) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const draw = canvas.getContext('2d')
    draw.drawImage(image, 0, 0)
    const light = (rgb) => {
      const [r, g, b] = rgb.map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const front = light(text.match(/[\d.]+/g).slice(0, 3).map(Number))
    const { data: pixels } = draw.getImageData(0, 0, image.width, image.height)
    let lowest = Infinity
    for (let at = 0; at < pixels.length; at += 4) {
      const behind = light([...pixels.slice(at, at + 3)])
      lowest = Math.min(lowest, (Math.max(front, behind) + 0.05) / (Math.min(front, behind) + 0.05))
    }
    return lowest
  }, [png.toString('base64'), color])
}

/** An element's words against what is drawn behind them. */
async function contrast(page, element) {
  const color = await element.evaluate((el) => getComputedStyle(el).color)
  const words = await element.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { x, y, width, height } = range.getBoundingClientRect()
    el.style.setProperty('-webkit-text-fill-color', 'transparent')
    return { x, y, width, height }
  })
  const ratio = await lowest(page, words, color)
  await element.evaluate((el) => el.style.removeProperty('-webkit-text-fill-color'))
  return ratio
}

/** The button's outline against the backdrop right above and below it. */
async function outline(page, button) {
  const color = await button.evaluate((el) => getComputedStyle(el).borderTopColor)
  assert.match(color, /^rgb\(/, 'an outline that lets the backdrop through is measured wrong')
  const { x, y, width, height } = await button.boundingBox()
  const strips = [y - 4, y + height + 2].map((at) => ({ x: x + width / 4, y: at, width: width / 2, height: 2 }))
  return Math.min(await lowest(page, strips[0], color), await lowest(page, strips[1], color))
}

export const check = async () => {
  // Every look is measured before failing, so one run says which are unreadable.
  const unreadable = []
  for (const look of looks) {
    const held = {}
    const routes = Object.fromEntries(Object.entries(scans).map(([kind, { route }]) => [route, () => new Promise((resolve) => { held[kind] = resolve })]))
    await withApp({ account: 'pro', tabBar: 'ios', ...look, routes }, async (page) => {
      for (const [kind, scan] of Object.entries(scans)) {
        const where = `${look.theme} ${look.size} ${look.textScale}% ${kind}`
        await scan.open(page)
        await pickWhitePhoto(page, scan.input)
        const cancel = overlay(page).getByRole('button', { name: 'Cancel', exact: true })
        await cancel.waitFor()
        for (let waited = 0; !held[kind] && waited < 100; waited++) await later(50)
        assert.ok(held[kind], `${where}: the scan is on its way`)

        const measure = async (state) => {
          await later(400) // the press and its spring back
          const ratio = await contrast(page, cancel)
          if (ratio < ENOUGH) unreadable.push(`${where}, ${state}: ${ratio.toFixed(2)}:1`)
          if (process.env.HARNESS_SHOTS) {
            console.log(`${where}, ${state}: ${ratio.toFixed(2)}:1`)
            await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/795-${where.replace('%', '').replaceAll(' ', '-')}-${state}.png` })
          }
        }

        await page.mouse.move(1, 1)
        await measure('at rest')
        for (const [what, ratio, enough] of [
          ['message', await contrast(page, overlay(page).locator('.scan-pour-message')), ENOUGH],
          ["Cancel's outline", await outline(page, cancel), OUTLINE],
        ]) {
          if (ratio < enough) unreadable.push(`${where}, ${what}: ${ratio.toFixed(2)}:1, needs ${enough}:1`)
        }

        const box = await cancel.boundingBox()
        const [width, height] = look.size.split('x').map(Number)
        assert.ok(box.width >= 44 && box.height >= 44, `${where}: ${box.width}x${box.height} is under 44x44`)
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${where}: wholly on screen`)
        await assertClearOfTabBar(cancel)

        await cancel.hover()
        await measure('hovered')
        await page.mouse.down()
        await measure('pressed')
        await page.mouse.up()

        // The tap stopped the scan: the overlay goes, and a late answer shows nothing.
        await overlay(page).waitFor({ state: 'detached', timeout: 4000 })
        held[kind](scan.answer)
        await later(600)
        assert.equal(await overlay(page).count(), 0, `${where}: the overlay stays away`)
        assert.equal(await page.locator(scan.result).count(), 0, `${where}: nothing from a stopped scan`)
      }
    })
  }
  assert.deepEqual(unreadable, [], `words need ${ENOUGH}:1, the outline ${OUTLINE}:1`)
}
