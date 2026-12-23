/**
 * Takes the raw store captures (#514): the real app from the render harness,
 * the fixture's data, every set in both themes. Nothing is drawn, moved or
 * recoloured; on iPhone sizes the tab bar's space is simply left as the app
 * leaves it. Every check that can go wrong is in `problemsOn`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { PRO_CONFIG } from '../../src/config.ts'
import { TAB_BAR_PX, assertTheme, openApp, pageErrors, unansweredRequests } from '../harness/index.mjs'
import { pngProblems, sha256 } from './captures.mjs'
import { routes } from './fixture.mjs'
import { FORBIDDEN, SETS, SHOTS, THEMES, UNWANTED } from './shots.mjs'

const FORBIDDEN_TEXT = [...FORBIDDEN, ...Object.values(PRO_CONFIG).map((price) => price.toLowerCase())]

/** Runs in the page. `floor` is where the picture's usable part ends, in CSS px. */
function look({ unwanted, forbidden, floor }) {
  const problems = []
  const inPicture = (element) => {
    const box = element.getBoundingClientRect()
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth
  }
  for (const selector of unwanted) if ([...document.querySelectorAll(selector)].some(inPicture)) problems.push(`shows ${selector}`)
  for (const image of document.images) if (inPicture(image) && !(image.complete && image.naturalWidth)) problems.push(`has an image that didn't load: ${image.src}`)
  const text = document.body.innerText.toLowerCase()
  if (/loading|couldn't|undefined|\bnan\b/.test(text)) problems.push(`says "${text.match(/.{0,20}(loading|couldn't|undefined|\bnan\b).{0,20}/)[0]}"`)
  for (const word of forbidden) if (text.includes(word)) problems.push(`names "${word}"`)
  if (document.documentElement.scrollWidth > innerWidth) problems.push('scrolls sideways')
  if (!document.querySelector('#root .app .header')) problems.push("isn't the app")
  if (document.activeElement !== document.body) document.activeElement.blur()
  return { problems, floor: Math.min(floor, ...[...document.querySelectorAll('.tabs-dock, .wine-detail-footer')].filter(inPicture).map((bar) => bar.getBoundingClientRect().top)) }
}

/** Runs on one element: where it is, and how it is hidden or cut, if it is. */
function measure(element, floor) {
  const box = element.getBoundingClientRect()
  const problems = []
  if (box.width < 1 || box.height < 1) problems.push('is not shown')
  if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > floor) problems.push(`leaves the picture (${Math.round(box.top)} to ${Math.round(box.bottom)}, the picture ends at ${Math.round(floor)})`)
  // Something else on top, such as the header, a sheet or the dock.
  const inset = 2
  for (const [x, y] of [[box.left + box.width / 2, box.top + inset], [box.left + box.width / 2, box.bottom - inset], [box.left + box.width / 2, box.top + box.height / 2]]) {
    for (const top of document.elementsFromPoint(x, y)) {
      if (element.contains(top) || top.contains(element)) break
      // Only what is painted hides anything: a button's tap area reaches past what you see of it.
      const cover = top.getBoundingClientRect()
      const { backgroundColor, backgroundImage, backdropFilter } = getComputedStyle(top)
      const painted = backgroundImage !== 'none' || backdropFilter !== 'none' || !/^(rgba\(.*, 0\)|transparent)$/.test(backgroundColor) || /^(img|svg|canvas|video)$/i.test(top.tagName)
      if (painted && x >= cover.left && x <= cover.right && y >= cover.top && y <= cover.bottom) problems.push(`is covered by <${top.tagName.toLowerCase()} class="${top.getAttribute('class') ?? ''}">`)
    }
  }
  for (const part of [element, ...element.querySelectorAll('*')]) {
    const style = getComputedStyle(part)
    if (part.clientWidth && style.overflowX !== 'visible' && part.scrollWidth > part.clientWidth + 1) problems.push(`has text cut short: "${part.textContent.slice(0, 40)}"`)
  }
  return { problems: [...new Set(problems)], box: { x: box.x, y: box.y, width: box.width, height: box.height } }
}

/** Everything wrong with the shot on screen, and where its claim is. */
async function problemsOn(page, shot, set, theme) {
  const height = Number(set.size.split('x')[1])
  const { problems, floor } = await page.evaluate(look, { unwanted: UNWANTED, forbidden: FORBIDDEN_TEXT, floor: height - (set.tabBar ? TAB_BAR_PX : 0) })
  await assertTheme(page, theme).catch((error) => problems.push(error.message))
  const boxes = { claim: [], pro: [] }
  const scaled = (box) => Object.fromEntries(Object.entries(box).map(([side, px]) => [side, Math.round(px * set.pixelRatio)]))
  for (const [kind, parts] of [['claim', shot.claim], ['pro', shot.pro.map((selector) => ({ selector, count: 1 }))]]) {
    for (const { selector, count } of parts) {
      const found = page.locator(selector)
      if ((await found.count()) < count) problems.push(`has ${await found.count()} of ${count} ${selector}`)
      for (let n = 0; n < Math.min(count, await found.count()); n++) {
        const { problems: wrong, box } = await found.nth(n).evaluate(measure, floor)
        problems.push(...wrong.map((what) => `${selector} ${n + 1} ${what}`))
        boxes[kind].push(scaled(box))
      }
    }
  }
  return { problems, ...boxes }
}

/** The picture once two in a row are the same, so nothing is still moving or loading. */
async function steadyPicture(page) {
  await page.evaluate(() => document.fonts.ready)
  let before = null
  for (const deadline = Date.now() + 10_000; Date.now() < deadline;) {
    await page.waitForTimeout(250)
    const now = await page.screenshot({ caret: 'hide' })
    if (before?.equals(now)) return now
    before = now
  }
  throw new Error('the screen never stopped changing')
}

/** Writes every capture into `folder` and returns their entries for captures.json, with every problem found. */
export async function captureAll(folder, report = console.log) {
  const captures = []
  const failures = []
  for (const set of SETS) for (const theme of THEMES) {
    const page = await openApp({ account: 'free', theme, size: set.size, pixelRatio: set.pixelRatio, tabBar: set.tabBar, routes: routes() })
    try {
      for (const shot of SHOTS) {
        const file = `${set.id}/${theme}/${shot.id}.png`
        let problems
        try {
          await shot.open(page)
          await steadyPicture(page)
          const found = await problemsOn(page, shot, set, theme)
          // Playwright's PNG can carry an alpha channel; the stores refuse one.
          const png = await sharp(await steadyPicture(page)).removeAlpha().png({ compressionLevel: 9, palette: false }).toBuffer()
          problems = [...found.problems, ...pngProblems(png, set)]
          mkdirSync(dirname(join(folder, file)), { recursive: true })
          writeFileSync(join(folder, file), png)
          captures.push({
            set: set.id, theme, shot: shot.id, file, width: set.width, height: set.height, pixelRatio: set.pixelRatio,
            tabBarSpace: set.tabBar ? Math.round(TAB_BAR_PX * set.pixelRatio) : 0, claim: found.claim, pro: found.pro, sha256: sha256(png),
          })
          await shot.leave?.(page)
        } catch (error) {
          problems = [error.message.split('\n')[0]]
        }
        problems.push(...pageErrors(page).map((error) => `page error: ${error}`), ...unansweredRequests().map((request) => `unanswered request: ${request}`))
        report(`STORE_CAPTURE ${problems.length ? 'FAIL' : 'PASS'} ${file}${problems.map((problem) => `\n  ${problem}`).join('')}`)
        failures.push(...problems.map((problem) => `${file}: ${problem}`))
      }
    } finally {
      await page.close()
    }
  }
  return { captures, failures }
}
