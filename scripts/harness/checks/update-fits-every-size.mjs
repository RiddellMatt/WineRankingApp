import assert from 'node:assert/strict'
import { assertTheme } from '../index.mjs'
import { expectOnlyGate, gate, versionFile, withApp } from '../check-helpers.mjs'

export const name = 'update: whole at both sizes, themes and up to 150% text, and still there when the app has crashed (#454)'

export const check = async () => {
  await Promise.all(['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 125, 150].map((textScale) => withApp({ size, theme, textScale, phone: 'ios', routes: versionFile().routes }, async (page) => {
    const where = `${size} ${theme} ${textScale}`
    await gate(page).waitFor()
    const { hidden, button, room } = await page.evaluate(() => {
      const inside = (box) => box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
      const parts = [...document.querySelectorAll('.update-gate :is(img, h1, p, button)')]
      const { height, bottom } = document.querySelector('.update-gate-btn').getBoundingClientRect()
      const body = document.querySelector('.update-gate-body')
      return { hidden: parts.filter((part) => !inside(part.getBoundingClientRect()) || part.scrollWidth > part.clientWidth + 1).length, button: [height, bottom], room: body.clientHeight - body.scrollHeight }
    })
    assert.equal(hidden, 0, where)
    assert.ok(button[0] >= 44, `${where}: ${button[0]}px high`)
    assert.ok(room >= 0, `${where}: nothing needs scrolling`)
    await assertTheme(page, theme)
    // Held sideways, the title, message and button are all still there, by scrolling if need be.
    const [width, height] = size.split('x').map(Number)
    await page.setViewportSize({ width: height, height: width })
    for (const part of ['h1', '.update-gate-copy p', '.update-gate-btn']) {
      const found = page.locator(`.update-gate ${part}`)
      await found.scrollIntoViewIfNeeded()
      assert.ok(await found.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const body = document.querySelector('.update-gate-body')
        const room = body.contains(element) ? body.getBoundingClientRect() : { top: 0, bottom: innerHeight }
        return box.top >= room.top - 1 && box.bottom <= room.bottom + 1
      }), `${where} sideways: ${part}`)
    }
    if (textScale === 100) assert.ok(await page.evaluate(() => {
      const body = document.querySelector('.update-gate-body')
      return body.scrollHeight <= body.clientHeight
    }), `${where} sideways: nothing needs scrolling`)
  })))))
  const server = versionFile()
  server.allow()
  await withApp({ account: 'free', phone: 'ios', routes: server.routes }, async (page) => {
    // Any render crash will do: a name that isn't text.
    await page.route(/rest\/v1\/wines/, (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([{ id: '1', name: { broken: true }, status: 'tried' }]) }))
    server.block()
    await page.reload()
    await page.locator('.app-crash').waitFor({ state: 'attached' })
    await expectOnlyGate(page, 'crashed')
  })
}
