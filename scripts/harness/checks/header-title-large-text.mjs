import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { planServer, tab, withApp } from '../check-helpers.mjs'
import { SETTINGS_SECTION_TITLES } from '../../../src/components/accountSettings.ts'

export const name = 'settings titles at large text: whole, on two lines at most, clear of a full-size Back, whatever it is called; at normal size centred on one line (#796, #655)'

const { menu: _menu, appearance: APPEARANCE, ...PAGES } = SETTINGS_SECTION_TITLES
/** The row in More that opens each page. */
const ROWS = { profile: /^Edit profile/, subscription: /^Manage subscription/, notifications: /^Notifications/, ranking: /^Ranking preference/, 'rating-tips': /^Rating tips/ }

const FRIEND = '33333333-0000-4000-8000-000000000001'
const LONG_NAME = 'Maximiliana Featherstonehaugh-Cholmondeley'
const friendRoutes = {
  'GET /rest/v1/friendships': () => ({ status: 200, body: [{ id: '33333333-0000-4000-8000-000000000011', requester_id: USER_ID, addressee_id: FRIEND, status: 'accepted', created_at: new Date(NOW).toISOString() }] }),
  'POST /rest/v1/rpc/friend_profiles': () => ({ status: 200, body: [{ id: FRIEND, display_name: LONG_NAME, avatar_url: null, taste_prior: null }] }),
  'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(FRIEND) ? { status: 200, body: [] } : undefined),
}

const shot = async (page, file) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${file.replaceAll(/[ %]+/g, '-')}.png` })
}

/** The pushed header as drawn: by the title's letters, not its box. */
const readHeader = (page) => page.evaluate(() => {
  const title = document.querySelector('.header-page-title')
  const node = title.firstChild
  const lineTops = (range) => new Set([...range.getClientRects()].map(({ top }) => Math.round(top)))
  const range = document.createRange()
  range.selectNodeContents(title)
  const letters = range.getBoundingClientRect()
  const lines = lineTops(range).size
  const broken = [...node.data.matchAll(/\S+/g)].filter(({ index, 0: word }) => {
    range.setStart(node, index)
    range.setEnd(node, index + word.length)
    return lineTops(range).size > 1
  }).map(([word]) => word)
  const button = document.querySelector('.nav-back')
  const back = button.getBoundingClientRect()
  const label = button.querySelector('span')
  const chevron = button.querySelector('.nav-back-chevron').getBoundingClientRect()
  return {
    title: node.data, lines, broken,
    // A line's letters are up to 2px taller than its 1.2 line height; a hidden line is far more.
    cut: title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight + 2,
    onScreen: letters.left >= 0 && letters.right <= innerWidth,
    offCentre: Math.abs((letters.left + letters.right) / 2 - innerWidth / 2),
    gap: letters.left - back.right,
    label: label.textContent,
    labelWhole: label.getClientRects().length === 1 && label.getBoundingClientRect().right <= back.right && back.left >= 0,
    chevronShows: chevron.width > 0 && chevron.left >= 0,
    backHeight: back.height,
  }
})

function assertBack(header, label, where) {
  assert.equal(header.label, label, where)
  assert.ok(header.labelWhole && header.chevronShows, `${where}: Back is cut`)
  assert.ok(header.backHeight >= 44, `${where}: Back is ${header.backHeight}px tall`)
  assert.ok(header.gap >= 0, `${where}: the title is ${-header.gap}px over Back`)
}

async function assertWhole(page, title, label, where) {
  const header = await readHeader(page)
  assert.equal(header.title, title, where)
  assert.equal(header.cut, false, `${where}: the title is cut`)
  assert.deepEqual(header.broken, [], `${where}: broken mid-word`)
  assert.ok(header.lines <= 2, `${where}: ${header.lines} lines`)
  assert.ok(header.onScreen, `${where}: off the screen`)
  assertBack(header, label, where)
  return header
}

/** Every settings page from More. */
async function assertPages(page, where, each = () => {}) {
  await tab(page, 'More')
  for (const [section, title] of Object.entries(PAGES)) {
    await page.locator('.content').getByRole('button', { name: ROWS[section] }).click()
    await page.locator('.header-page-title', { hasText: title }).waitFor()
    each(await assertWhole(page, title, 'More', `${title} ${where}`), `${title} ${where}`)
    await shot(page, `${section} ${where}`)
    if (section === 'profile') {
      // No row opens Appearance today, so its title is tried in this header.
      await page.locator('.header-page-title').evaluate((element, words) => { element.firstChild.data = words }, APPEARANCE)
      each(await assertWhole(page, APPEARANCE, 'More', `${APPEARANCE} ${where}`), `${APPEARANCE} ${where}`)
      await page.locator('.header-page-title').evaluate((element, words) => { element.firstChild.data = words }, title)
    }
    await page.locator('.nav-back').click()
    await page.locator('.header-profile').waitFor()
  }
}

const every = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => ({ size, theme })))

export const check = async () => {
  for (const look of every) {
    for (const textScale of [120, 135, 150]) {
      const where = `${look.size} ${look.theme} ${textScale}%`
      await withApp({ ...look, textScale, account: 'free', tabBar: 'ios' }, (page) => assertPages(page, where))
    }
    await withApp({ ...look, account: 'free', tabBar: 'ios' }, (page) => assertPages(page, `${look.size} ${look.theme} 100%`, (header, where) => {
      assert.equal(header.lines, 1, `${where}: one line`)
      assert.ok(header.offCentre <= 1, `${where}: ${header.offCentre}px off centre`)
    }))

    // From the name card, Back has a longer label.
    for (const from of ['Social', 'Profile']) {
      const server = planServer('free')
      server.set({ display_name: 'Wine lover' })
      await withApp({ ...look, textScale: 150, account: 'free', tabBar: 'ios', routes: server.routes }, async (page) => {
        if (from === 'Social') await tab(page, from)
        else await page.getByRole('button', { name: 'Profile', exact: true }).click()
        await page.getByRole('button', { name: 'Choose name' }).click()
        await page.locator('.nav-back').waitFor()
        const where = `from ${from} ${look.size} ${look.theme} 150%`
        await assertWhole(page, PAGES.profile, from, where)
        await shot(page, where)
      })
    }

    // A friend's long name may be cut; Back may not.
    for (const textScale of [100, 150]) {
      await withApp({ ...look, textScale, account: 'free', tabBar: 'ios', routes: friendRoutes }, async (page) => {
        const where = `friend ${look.size} ${look.theme} ${textScale}%`
        await tab(page, 'Social')
        await page.getByRole('button', { name: /^Friends/ }).first().click()
        await page.getByRole('button', { name: 'View cellar' }).click()
        await page.locator('.nav-back').waitFor()
        const header = await readHeader(page)
        assert.equal(header.title, `${LONG_NAME}'s cellar`, where)
        assert.ok(header.onScreen, `${where}: off the screen`)
        assertBack(header, 'Friends', where)
        await shot(page, where)
        await page.locator('.nav-back').click()
        await page.locator('.header-profile').waitFor()
      })
    }
  }

  await withApp({ textScale: 150, account: 'free', tabBar: 'ios', offline: true }, (page) => assertPages(page, 'offline 375x667 red 150%'))
  // Without the iOS tab bar, as on Android.
  await withApp({ textScale: 150, account: 'free' }, (page) => assertPages(page, 'own dock 375x667 red 150%'))
}
