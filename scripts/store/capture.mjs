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
  const bars = [...document.querySelectorAll('.tabs-dock, .wine-detail-footer')].filter(inPicture)
  return { problems, floor: Math.min(floor, ...bars.map((bar) => bar.getBoundingClientRect().top)) }
}

/**
 * Runs in the page: every line of text, and every chip, button or icon, that an
 * edge of the picture cuts in two. The bottom is the file's own edge, the dock,
 * a sheet's footer, or the edge of whatever scrolls; the top is where scrolled
 * content goes under the header. Cards may run past an edge. On iPhone, the tab
 * bar's space is not an edge: content runs on under the bar.
 */
function sliced() {
  const bars = [...document.querySelectorAll('.tabs-dock, .wine-detail-footer')].filter((bar) => bar.checkVisibility() && bar.getBoundingClientRect().height)
  const sheet = document.querySelector('.wine-detail-sheet')
  const cut = []
  const check = (element, box, what) => {
    // The bars themselves, and what a sheet dims behind it, are not at an edge.
    if (!box.height || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    if (bars.some((bar) => bar.contains(element)) || (sheet && !sheet.contains(element))) return
    const bottoms = [innerHeight, ...bars.map((bar) => bar.getBoundingClientRect().top)]
    const tops = []
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY === 'visible') continue
      bottoms.push(parent.getBoundingClientRect().bottom)
      tops.push(parent.getBoundingClientRect().top)
    }
    if ([Math.min(...bottoms), ...tops].some((edge) => box.top < edge - 1 && box.bottom > edge + 1)) cut.push(`an edge cuts through ${what}`)
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node; (node = texts.nextNode());) {
    if (!node.textContent.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const box of range.getClientRects()) check(node.parentElement, box, `the text "${node.textContent.trim().slice(0, 40)}"`)
  }
  const clear = (colour) => /^(rgba\(.*, 0\)|transparent)$/.test(colour)
  for (const element of document.body.querySelectorAll('*')) {
    const box = element.getBoundingClientRect()
    // A chip is small; anything taller than a row of buttons is a card.
    if (box.height > 64) continue
    const style = getComputedStyle(element)
    const painted = /^(button|input|img|svg)$/i.test(element.tagName) || !clear(style.backgroundColor) || (parseFloat(style.borderTopWidth) > 0 && !clear(style.borderTopColor))
    if (painted) check(element, box, `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') ?? ''}">`)
  }
  return [...new Set(cut)]
}

/** Runs on one element: where it is, and how it is hidden or cut, if it is. */
function measure(element, floor) {
  const box = element.getBoundingClientRect()
  const problems = []
  if (box.width < 1 || box.height < 1) problems.push('is not shown')
  if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) problems.push('is hidden or at opacity 0')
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

/** Makes the marked elements' text invisible, to see what it was painting. */
const UNPAINT = '[data-store-probe], [data-store-probe] *, [data-store-probe] *::before, [data-store-probe] *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; caret-color: transparent !important; transition: none !important }'
/** How far a pixel must change, in any channel of 255, to count as ink. */
const INK = 24

/** Runs on one element: a box for every character of its text. Emoji keep their colours, so are left out. */
function characters(element) {
  const found = []
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let node; (node = texts.nextNode());) {
    let at = 0
    for (const character of node.textContent) {
      const range = document.createRange()
      range.setStart(node, at)
      at += character.length
      range.setEnd(node, at)
      if (/\s|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Mark}|\u200d/u.test(character)) continue
      const box = range.getBoundingClientRect()
      if (box.width && box.height) found.push({ character, x: box.x, y: box.y, width: box.width, height: box.height })
    }
  }
  element.setAttribute('data-store-probe', '')
  return found
}

/**
 * Whether the picture really shows the text of what carries the claim. It takes
 * the screen again with that text made transparent: a character that changes no
 * pixel wasn't there to see, whatever hid it (opacity, colour, something on top).
 */
async function unseen(page, elements, pixelRatio) {
  const pixels = async () => sharp(await page.screenshot({ caret: 'hide' })).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const parts = []
  for (const { handle, name } of elements) parts.push({ name, characters: await handle.evaluate(characters) })
  // Marking changes nothing; only the style below does.
  const shown = await pixels()
  const style = await page.addStyleTag({ content: UNPAINT })
  const without = await pixels()
  await style.evaluate((element) => element.remove())
  for (const { handle } of elements) await handle.evaluate((element) => element.removeAttribute('data-store-probe'))
  const { width, height } = shown.info
  const inked = ({ x, y, width: w, height: h }) => {
    for (let row = Math.max(0, Math.floor(y * pixelRatio)); row < Math.min(height, Math.ceil((y + h) * pixelRatio)); row++) {
      for (let column = Math.max(0, Math.floor(x * pixelRatio)); column < Math.min(width, Math.ceil((x + w) * pixelRatio)); column++) {
        const at = (row * width + column) * 3
        if ([0, 1, 2].some((channel) => Math.abs(shown.data[at + channel] - without.data[at + channel]) > INK)) return true
      }
    }
    return false
  }
  return parts.flatMap(({ name, characters: all }) => {
    if (!all.length) return [`${name} has no text to see`]
    const missing = all.filter((one) => !inked(one))
    return missing.length ? [`${name} can't be seen: ${missing.length} of ${all.length} characters paint nothing ("${missing.map((one) => one.character).join('').slice(0, 30)}")`] : []
  })
}

/** Everything wrong with the shot on screen, and where its claim is. */
async function problemsOn(page, shot, set, theme) {
  const height = Number(set.size.split('x')[1])
  const { problems, floor } = await page.evaluate(look, { unwanted: UNWANTED, forbidden: FORBIDDEN_TEXT, floor: height - (set.tabBar ? TAB_BAR_PX : 0) })
  await assertTheme(page, theme).catch((error) => problems.push(error.message))
  problems.push(...(await page.evaluate(sliced)))
  const boxes = { claim: [], pro: [] }
  const elements = []
  const scaled = (box) => Object.fromEntries(Object.entries(box).map(([side, px]) => [side, Math.round(px * set.pixelRatio)]))
  for (const [kind, parts] of [['claim', shot.claim], ['pro', shot.pro.map((selector) => ({ selector, count: 1 }))]]) {
    for (const { selector, count } of parts) {
      const found = page.locator(selector)
      if ((await found.count()) < count) problems.push(`has ${await found.count()} of ${count} ${selector}`)
      for (let n = 0; n < Math.min(count, await found.count()); n++) {
        const { problems: wrong, box } = await found.nth(n).evaluate(measure, floor)
        problems.push(...wrong.map((what) => `${selector} ${n + 1} ${what}`))
        boxes[kind].push(scaled(box))
        elements.push({ handle: await found.nth(n).elementHandle(), name: `${selector} ${n + 1}` })
      }
    }
  }
  problems.push(...(await unseen(page, elements, set.pixelRatio)))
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
export async function captureAll(folder, report = console.log, { sets = SETS, themes = THEMES, css = '' } = {}) {
  const captures = []
  const failures = []
  for (const set of sets) for (const theme of themes) {
    const page = await openApp({ account: 'free', theme, size: set.size, pixelRatio: set.pixelRatio, tabBar: set.tabBar, routes: routes() })
    try {
      // Only scripts/store/sabotage.mjs passes `css`, to prove the checks catch it.
      if (css) await page.addStyleTag({ content: css })
      for (const shot of SHOTS) {
        const file = `${set.id}/${theme}/${shot.id}.png`
        let problems
        try {
          await shot.open(page)
          await steadyPicture(page)
          // As a thumb would: far enough that no line or chip is cut at an edge.
          const by = shot.scroll?.[set.id]
          if (by) await page.locator('.content').evaluate((content, px) => { content.scrollTop += px }, by)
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
