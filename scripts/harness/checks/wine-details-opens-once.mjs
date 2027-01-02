import assert from 'node:assert/strict'
import { NOW, USER_ID, wineRow } from '../backend.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'a wine\'s details, with motion on: the card grows into the sheet and the sheet then stays put; without View Transitions it slides up once; by button or drag it slides down; the next wine opens the same; a friend\'s wine too; with Reduce Motion nothing moves (#1113)'

const FRIEND = '33333333-0000-4000-8000-000000000001'
const friends = {
  'GET /rest/v1/friendships': [{ id: '33333333-0000-4000-8000-000000000011', requester_id: USER_ID, addressee_id: FRIEND, status: 'accepted', created_at: new Date(NOW).toISOString() }],
  'POST /rest/v1/rpc/friend_profiles': [{ id: FRIEND, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
  'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(FRIEND) ? { status: 200, body: [0, 1, 2].map((n) => wineRow(n, 'tried', FRIEND, NOW)) } : undefined),
}
const MINE = '.wine-list .wine-main'
const THEIRS = '.cellar-row-open'

/** Notes, for every frame from now on, where each wine sheet's top is and whether a card is growing. */
const watch = (page) => page.evaluate(() => {
  const frames = (window.sheetFrames = [])
  const look = () => {
    if (window.sheetFrames !== frames) return
    frames.push({
      sheets: [...document.querySelectorAll('.wine-detail-sheet')].map((sheet) => ({ wine: sheet.getAttribute('aria-labelledby'), top: Math.round(sheet.getBoundingClientRect().top) })),
      growing: document.documentElement.classList.contains('vt-grow'),
    })
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})
const seen = (page) => page.evaluate(() => {
  const frames = window.sheetFrames
  window.sheetFrames = null
  return frames
})
/** Nothing grows, and well over a slide's 250 ms of frames have passed since. */
const settled = (page) => page.evaluate(() => new Promise((done) => {
  let still = 0
  const look = () => {
    still = document.documentElement.classList.contains('vt-grow') ? 0 : still + 1
    if (still > 40) done()
    else requestAnimationFrame(look)
  }
  look()
}))
const rises = (tops) => tops.every((top, i) => i === 0 || top >= tops[i - 1])

export const check = async () => {
  await Promise.all(looks.filter(({ size, theme, textScale }) => textScale === 100 && (size === '375x667') === (theme === 'red')).map(async (look) => {
    const height = Number(look.size.split('x')[1])
    for (const motion of ['grows', 'slides', 'reduced']) {
      const where = `${Object.values(look).join(' ')}, ${motion}`
      await withApp({ ...look, account: 'pro', tabBar: 'ios', routes: friends }, async (page) => {
        const broken = []
        page.on('pageerror', (error) => broken.push(error.message))
        await page.emulateMedia({ reducedMotion: motion === 'reduced' ? 'reduce' : 'no-preference' })
        if (motion === 'slides') await page.evaluate(() => { document.startViewTransition = undefined })
        const sheet = page.locator('.wine-detail-sheet')

        /** The tops of the sheet that is open at the end: one place from the first frame, or one way up. */
        const opens = async (what, start) => {
          await watch(page)
          await start()
          await sheet.last().waitFor()
          await settled(page)
          const frames = await seen(page)
          const [{ wine }] = frames.at(-1).sheets
          const opened = frames.map(({ sheets, growing }) => ({ growing, top: sheets.find((each) => each.wine === wine)?.top })).filter(({ top }) => top !== undefined)
          const tops = opened.map(({ top }) => top)
          const rest = tops.at(-1)
          const path = `${where}, ${what}: ${[...new Set(tops)].join(' ')}`
          assert.ok(rest < height / 2, path)
          if (motion === 'slides') {
            assert.ok(tops[0] > rest + 100, `${path}: it didn't slide up`)
            assert.ok(rises([...tops].reverse()), `${path}: it went down again`)
          } else {
            assert.ok(tops.every((top) => top === rest), `${path}: it moved after it was in place`)
          }
          assert.equal(opened.some(({ growing }) => growing), motion === 'grows', `${path}: whether the card grew`)
        }
        const closes = async (what, start) => {
          const rest = Math.round((await sheet.boundingBox()).y)
          await watch(page)
          await start()
          await sheet.waitFor({ state: 'detached' })
          const tops = (await seen(page)).flatMap(({ sheets }) => sheets.map(({ top }) => top))
          const path = `${where}, ${what}: ${[...new Set(tops)].join(' ')}`
          assert.ok(rises(tops), `${path}: it went up again`)
          if (motion !== 'reduced') assert.ok(tops.at(-1) > rest + (height - rest) * 0.8, `${path}: it didn't slide down`)
          else if (what !== 'drag') assert.ok(tops.every((top) => top === rest), `${path}: it moved`)
        }
        const open = (wines, n = 0) => () => page.locator(wines).nth(n).click()
        const button = () => sheet.getByRole('button', { name: 'Close' }).click()
        const drag = async () => {
          const grabber = await sheet.locator('.sheet-grabber').boundingBox()
          const x = grabber.x + grabber.width / 2
          await page.mouse.move(x, grabber.y + 2)
          await page.mouse.down()
          await page.mouse.move(x, grabber.y + height * 0.5, { steps: 8 })
          await page.mouse.up()
        }

        await opens('first', open(MINE))
        await closes('button', button)
        await opens('the next wine', open(MINE, 1))
        await closes('drag', drag)
        // Another wine at once: as soon as the first has gone, then while it is still on its way out.
        await opens('again', open(MINE))
        for (const gone of [true, false]) {
          await opens(gone ? 'right after the last' : 'during the exit of the last', () => page.evaluate(async ([wines, gone]) => {
            const first = document.querySelector('.wine-detail-sheet')
            first.querySelector('.sheet-close').click()
            await new Promise((done) => {
              const wait = () => (gone ? first.isConnected : first.isConnected && !first.closest('.is-closing')) ? requestAnimationFrame(wait) : done()
              requestAnimationFrame(wait)
            })
            document.querySelectorAll(wines)[gone ? 1 : 0].click()
          }, [MINE, gone]))
        }
        await closes('button', button)
        // The first is closed while its card still grows, and the next one's growth cuts that one short.
        await opens('before the last has grown', () => page.evaluate(async (wines) => {
          const wait = (ms) => new Promise((done) => setTimeout(done, ms))
          const cards = document.querySelectorAll(wines)
          cards[0].click()
          while (!document.querySelector('.wine-detail-sheet')) await wait(5)
          await wait(20)
          document.querySelector('.wine-detail-sheet .sheet-close').click()
          await wait(100)
          cards[1].click()
        }, MINE))
        await closes('button', button)

        await tab(page, 'Social')
        await page.getByRole('button', { name: /^Friends/ }).first().click()
        await page.getByRole('button', { name: 'View cellar' }).click()
        await page.locator(THEIRS).first().waitFor()
        await page.waitForTimeout(600) // the page itself slides in
        await opens("a friend's wine", open(THEIRS))
        await closes('button', button)
        assert.deepEqual(broken, [], where)
      })
    }
  }))
}
