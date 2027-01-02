import assert from 'node:assert/strict'
import { createBackend, NOW, USER_ID, wineRow, withRows } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { later, withApp } from '../check-helpers.mjs'

export const name = 'The Add tab: the red button asks for the camera and Photos for a picture, for a label, a menu and a shelf; consent comes first; a full cellar stops only what it must (#1016)'

const LABEL = { status: 200, body: { label: { name: 'Hill House', winery: 'Hill Estate', vintage: 2019, varietal: 'Merlot', region: 'Oregon', type: 'Red', uncertain: [] }, remaining: 3 } }
const LIST = { status: 200, body: { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }, { name: 'Orchard Bend Malbec', vintage: '2020', price: '$39' }], remaining: 3 } }
const BUTTON = { Label: 'Scan label', Menu: 'Scan a menu', Shelf: 'Scan a shop shelf' }

const openTab = async (page) => {
  await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
  await page.locator('.finder').waitFor()
}
const mode = (page, name) => page.locator('.finder-modes').getByText(name, { exact: true }).click()
const press = (page, name) => page.getByRole('button', { name, exact: true }).click()
const shutter = (page) => page.locator('.finder-shutter')
const sheetName = (page) => page.locator('.read-wine h3')
/** Taps, and says what the phone is asked for: its camera, or its photos. */
async function asked(page, name) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), press(page, name)])
  const capture = await chooser.element().evaluate((input) => input.getAttribute('capture'))
  return { chooser, from: capture === 'environment' ? 'camera' : capture === null ? 'photos' : capture }
}
const photo = async (page) => ({ name: 'photo.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 200 } }) })

export const check = async () => {
  const sent = []
  const routes = {
    'POST /functions/v1/scan-label': () => (sent.push('label'), LABEL),
    'POST /functions/v1/scan-menu': ({ body }) => (sent.push(body?.mode ?? 'menu'), LIST),
  }

  // One tap each, from every kind of scan, and the photo ends up where it should.
  await withApp({ account: 'guest', tabBar: 'ios', routes }, async (page) => {
    await openTab(page)
    for (const [kind, button] of Object.entries(BUTTON)) {
      await mode(page, kind)
      assert.equal((await asked(page, button)).from, 'camera', `${kind}: the red button`)
      assert.equal((await asked(page, 'Photos')).from, 'photos', `${kind}: Photos`)
      assert.equal(await page.getByText('Example', { exact: true }).count(), 1, `${kind}: the picture says it is an example`)
      assert.equal(await page.getByRole('button', { name: 'Type it in' }).count(), kind === 'Label' ? 1 : 0, kind)
      assert.equal(await page.getByRole('button', { name: 'Want to try', exact: true }).count(), kind === 'Label' ? 1 : 0, kind)
    }
    assert.equal(await page.locator('.wine-form-modal').count(), 0, 'a camera closed without a photo leaves the tab as it was')
    assert.deepEqual(sent, [])

    for (const [wish, hint, list] of [['I tried it', 'To your cellar', 'cellar'], ['Want to try', 'To your want-to-try list', 'wishlist']]) {
      for (const button of ['Scan label', 'Photos']) {
        await mode(page, 'Label')
        await press(page, wish)
        const { chooser } = await asked(page, button)
        await chooser.setFiles(await photo(page))
        await sheetName(page).waitFor()
        assert.equal(await sheetName(page).innerText(), 'Hill House')
        assert.equal(await page.locator('.modal-destination-hint').innerText(), hint, `${wish}, ${button}`)
        await page.keyboard.press('Escape')
        // The scanned wine isn't saved yet, so closing asks first (#696).
        const question = page.getByRole('alertdialog')
        await question.waitFor()
        assert.equal(await question.locator('p').innerText(), `This wine isn't in your ${list} yet.`, `${wish}, ${button}`)
        await question.getByRole('button', { name: 'Discard' }).click()
        await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
      }
    }
    assert.equal(sent.length, 4, 'each photo is sent once')

    // A menu and a shelf from the camera: the results are as they were, and kept with their kind.
    for (const kind of ['Menu', 'Shelf']) {
      await mode(page, kind)
      const { chooser } = await asked(page, BUTTON[kind])
      await chooser.setFiles(await photo(page))
      await page.locator('.menu-results-title').filter({ hasText: kind === 'Menu' ? '2 wines on this menu' : '2 wines on this shelf' }).waitFor()
      assert.equal(await page.locator('.finder-stage').count(), 0, 'the picture makes room for the results')
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'More' }).click()
      await page.locator('.finder').waitFor({ state: 'detached' })
      await openTab(page)
      assert.equal(await page.locator('.finder-modes [aria-pressed=true]').innerText(), kind)
      assert.equal(await page.locator('.menu-result').count(), 2, `${kind}: kept`)
    }
    assert.deepEqual(sent.slice(4).length, 2)
  })

  // Nothing is sent before a yes, from any of the three.
  for (const [kind, button] of Object.entries(BUTTON)) {
    sent.length = 0
    await withApp({ account: 'guest', tabBar: 'ios', aiScan: 'unset', routes }, async (page) => {
      await openTab(page)
      await mode(page, kind)
      const { chooser } = await asked(page, button)
      await chooser.setFiles(await photo(page))
      await page.locator('.ai-consent-sheet').waitFor()
      await later(400)
      assert.deepEqual(sent, [], `${kind}: not sent while the question is up`)
    })
  }

  // A full cellar: a wine tried goes to Pro without the camera; to try, menus and shelves still work.
  const fullCellar = Array.from({ length: 20 }, (_, n) => wineRow(n, 'tried', USER_ID, NOW))
  const guest = createBackend({ account: 'guest' })
  await withApp({
    account: 'guest', tabBar: 'ios',
    routes: { ...routes, 'GET /rest/v1/wines': async (request) => withRows(await guest.handle(request), fullCellar) },
  }, async (page) => {
    await openTab(page)
    await page.getByRole('heading', { name: 'Your free cellar is full' }).waitFor()
    assert.match(await page.locator('.finder-words').innerText(), /20 of 20 wines\. Tap the button to go Pro\. Menus, shelves and want to try still work\./)
    let choosers = 0
    page.on('filechooser', () => choosers++)
    for (const way of ['Go Pro', 'Photos', 'Type it in']) {
      await press(page, way)
      await page.locator('.pro-paywall').waitFor()
      await page.locator('.pro-paywall').getByRole('button', { name: 'Close' }).first().click()
      await page.locator('.pro-paywall').waitFor({ state: 'detached' })
    }
    assert.equal(choosers, 0, 'no camera for a wine that has no room')
    for (const kind of ['Menu', 'Shelf']) {
      await mode(page, kind)
      assert.equal((await asked(page, BUTTON[kind])).from, 'camera', `${kind} with a full cellar`)
    }
    await mode(page, 'Label')
    await press(page, 'Want to try')
    const { chooser } = await asked(page, 'Scan label')
    await chooser.setFiles(await photo(page))
    await sheetName(page).waitFor()
    const [saved] = await Promise.all([
      page.waitForRequest((request) => request.method() === 'POST' && new URL(request.url()).pathname === '/rest/v1/wines'),
      page.getByRole('button', { name: 'Save to try', exact: true }).click(),
    ])
    assert.equal([saved.postDataJSON()].flat()[0].status, 'wishlist')
    await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
  })

  // The buttons are in reach without a scroll, in every state.
  for (const size of ['375x667', '430x932']) {
    for (const textScale of [100, 150]) {
      for (const account of ['pro', 'guest', 'free']) {
        await withApp({ account, size, textScale, tabBar: 'ios' }, async (page) => {
          await openTab(page)
          for (const kind of Object.keys(BUTTON)) {
            await mode(page, kind)
            for (const wish of kind === 'Label' ? [false, true] : [false]) {
              if (wish) await press(page, 'Want to try')
              await page.locator('.content').evaluate((box) => (box.scrollTop = 0))
              await assertClearOfTabBar(shutter(page)).catch((error) => assert.fail(`${account} ${size} ${textScale}% ${kind}${wish ? ', to try' : ''}: ${error.message}`))
            }
          }
        })
      }
    }
  }

  // Offline, the message covers none of the ways to add a wine, at any size, without a scroll.
  for (const size of ['375x667', '430x932']) {
    for (const textScale of [100, 130, 150]) {
      for (const account of ['free', 'guest']) {
        await withApp({ account, offline: true, size, textScale, tabBar: 'ios' }, async (page) => {
          await openTab(page)
          for (const kind of Object.keys(BUTTON)) {
            await mode(page, kind)
            for (const wish of kind === 'Label' ? [false, true] : [false]) {
              if (wish) await press(page, 'Want to try')
              await later(300)
              const gap = await page.evaluate(() => {
                const ends = [...document.querySelectorAll('.finder-controls button')].map((button) => button.getBoundingClientRect().bottom)
                return document.querySelector('.offline-banner').getBoundingClientRect().top - Math.max(...ends)
              })
              assert.ok(gap >= 0, `offline ${account} ${size} ${textScale}% ${kind}${wish ? ', to try' : ''}: clear without a scroll (${gap})`)
            }
          }
        })
      }
    }
  }

  // The way to Pro under the buttons takes taps over its whole 44px, and "Example" touches no corner.
  for (const size of ['375x667', '430x932']) {
    for (const textScale of [100, 130, 150]) {
      await withApp({ account: 'guest', size, textScale, tabBar: 'ios' }, async (page) => {
        await openTab(page)
        const tall = await page.locator('.menu-scan-note .link-btn').evaluate((link) => {
          const { left, width, top, bottom } = link.getBoundingClientRect()
          let hit = 0
          for (let y = top - 30; y < bottom + 30; y++) if (link.contains(document.elementFromPoint(left + width / 2, y))) hit++
          return hit
        })
        assert.ok(tall >= 44, `${size} ${textScale}%: Pro includes, ${tall}px`)
        for (const kind of Object.keys(BUTTON)) {
          await mode(page, kind)
          const touching = await page.evaluate(() => {
            const [word, corners] = ['.finder-example', '.finder-corners'].map((part) => document.querySelector(part).getBoundingClientRect())
            return word.right > corners.left && word.bottom > corners.top
          })
          assert.equal(touching, false, `${size} ${textScale}% ${kind}: "Example" and the frame's corner`)
        }
      })
    }
  }

  // A menu being read on the phone says so on Menu only.
  await withApp({ account: 'guest', tabBar: 'ios', aiScan: 'off', routes }, async (page) => {
    await openTab(page)
    await mode(page, 'Menu')
    const { chooser } = await asked(page, 'Scan a menu')
    await chooser.setFiles(await photo(page))
    await page.getByRole('heading', { name: /^Reading menu…/ }).waitFor()
    await mode(page, 'Shelf')
    await page.getByRole('heading', { name: 'Which one should you buy?' }).waitFor({ timeout: 1500 })
    assert.equal(await page.getByText(/Reading menu/).count(), 0)
  })
}
