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
import { paintedBottom, pngProblems, sha256 } from './captures.mjs'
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
  const bars = [...document.querySelectorAll('.tabs-dock, .wine-detail-footer')].filter(inPicture)
  const end = Math.min(floor, ...bars.map((bar) => bar.getBoundingClientRect().top))
  // Only what the picture shows: the last lines of a wine's sheet name a shop, past its footer.
  const past = [...document.querySelectorAll('.wine-detail-row')].filter((row) => row.getBoundingClientRect().top >= end)
  const shown = past.reduce((left, row) => left.replace(row.innerText.toLowerCase(), ''), text)
  for (const word of forbidden) if (shown.includes(word)) problems.push(`names "${word}"`)
  if (document.documentElement.scrollWidth > innerWidth) problems.push('scrolls sideways')
  if (!document.querySelector('#root .app .header')) problems.push("isn't the app")
  if (document.activeElement !== document.body) document.activeElement.blur()
  return { problems, floor: end }
}

/**
 * Runs in the page: where every line of text, chip, button, icon and card is, and
 * what the app itself cuts in two: at the header (scrolled content goes under
 * it), at a sheet's footer, at the sides, or with "…". `sideways` is the one row
 * that may run off the right. The bottom of the file is no edge here: what the
 * finished picture shows is decided in compose.mjs, which checks `parts` there.
 */
function survey(sideways) {
  const footers = [...document.querySelectorAll('.wine-detail-footer')].filter((bar) => bar.checkVisibility() && bar.getBoundingClientRect().height)
  const bars = [...footers, ...document.querySelectorAll('.tabs-dock')]
  const sheet = document.querySelector('.wine-detail-sheet')
  const list = document.querySelector('.content')
  const cut = new Set()
  const parts = []
  const check = (element, box, what, card = false, lined = false) => {
    // Hidden parts, words only a screen reader gets, and what a sheet dims behind it, are not in the picture.
    if (element.closest('.visually-hidden')) return
    if (!box.height || !box.width || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    if (sheet && !sheet.contains(element)) return
    const inBar = bars.some((bar) => bar.contains(element))
    const tops = []
    const bottoms = inBar ? [] : footers.map((bar) => bar.getBoundingClientRect().top)
    const rights = [innerWidth]
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(parent)
      const edge = parent.getBoundingClientRect()
      if (overflowY !== 'visible') {
        tops.push(edge.top)
        if (parent !== list) bottoms.push(edge.bottom)
      }
      if (overflowX !== 'visible') rights.push(edge.right)
      // What is around the scrolling page is the page's own size.
      if (parent === list) break
    }
    const top = Math.max(0, ...tops)
    const bottom = Math.min(innerHeight, ...bottoms)
    const right = Math.min(...rights)
    if (box.bottom <= top || box.top >= bottom || box.left >= right || box.right <= 0) return
    // Half a pixel is rounding; more leaves a line of a card or a letter under the header.
    const crosses = (edge) => box.top < edge - 0.5 && box.bottom > edge + 0.5
    if (tops.some(crosses) || (!card && bottoms.some(crosses))) cut.add(`an edge cuts through ${what}`)
    if (!(sideways && element.closest(sideways)) && (box.left < -0.5 || box.right > right + 0.5)) cut.add(`a side cuts through ${what}`)
    parts.push({ x: box.x, y: box.y, width: box.width, height: box.height, what, card, lined })
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node; (node = texts.nextNode());) {
    // Words for a screen reader only, clipped to a pixel, are in no picture.
    if (!node.textContent.trim() || node.parentElement.closest('.visually-hidden')) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const box of range.getClientRects()) check(node.parentElement, box, `the text "${node.textContent.trim().slice(0, 40)}"`)
  }
  // scrollWidth also counts a small link's invisible tap area.
  const textWidth = (element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    return range.getBoundingClientRect().width
  }
  const clear = (colour) => /^(rgba\(.*, 0\)|transparent)$/.test(colour)
  for (const element of document.body.querySelectorAll('*')) {
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const name = `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') ?? ''}">`
    if (style.textOverflow === 'ellipsis' && box.top < innerHeight && box.bottom > (sheet ?? list).getBoundingClientRect().top && !(sheet && !sheet.contains(element)) && textWidth(element) > box.width + 1) cut.add(`"${element.textContent.trim().slice(0, 40)}" is cut short`)
    const bordered = parseFloat(style.borderTopWidth) > 0 && !clear(style.borderTopColor)
    const painted = /^(button|input|img|svg)$/i.test(element.tagName) || !clear(style.backgroundColor) || bordered
    // A chip is small; anything taller than a row of buttons is a card, and only its edges matter.
    // `lined` says a small one has a bottom border, which the picture's edge must not touch.
    if (painted && box.height <= 64) check(element, box, name, false, parseFloat(style.borderBottomWidth) > 0 && !clear(style.borderBottomColor))
    else if (bordered && parseFloat(style.borderBottomWidth) > 0) check(element, box, name, true)
  }
  const box = sheet?.getBoundingClientRect()
  return { cut: [...cut], parts, floor: sheet ? innerHeight : Math.min(innerHeight, list.getBoundingClientRect().bottom), sheet: box ? { top: box.top, radius: parseFloat(getComputedStyle(sheet).borderTopLeftRadius) } : null }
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

/** The least of a character's own rows, and of its columns, that must be in the picture. */
const WHOLE = 0.8

/**
 * Runs on one element: for every character of its text, its box, and the rows
 * and columns of pixels it should ink, from drawing the same letter in the same
 * font on an empty canvas. Emoji keep their colours, so are left out.
 */
function characters(element) {
  const ratio = devicePixelRatio
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const drawn = new Map()
  const inkOf = (character, font, box) => {
    const width = Math.ceil(box.width * ratio)
    const height = Math.ceil(box.height * ratio)
    const key = `${character} ${font} ${width} ${height}`
    if (drawn.has(key)) return drawn.get(key)
    canvas.canvas.width = width
    canvas.canvas.height = height
    canvas.scale(ratio, ratio)
    canvas.font = font
    canvas.fillText(character, 0, canvas.measureText(character).fontBoundingBoxAscent)
    const { data } = canvas.getImageData(0, 0, width, height)
    const rows = new Set()
    const columns = new Set()
    for (let at = 0; at < width * height; at++) if (data[at * 4 + 3] > 127) { rows.add(Math.floor(at / width)); columns.add(at % width) }
    drawn.set(key, { rows: [...rows], columns: [...columns] })
    return drawn.get(key)
  }
  const found = []
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let node; (node = texts.nextNode());) {
    const style = getComputedStyle(node.parentElement)
    let at = 0
    for (const character of node.textContent) {
      const range = document.createRange()
      range.setStart(node, at)
      at += character.length
      range.setEnd(node, at)
      if (/\s|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Mark}|\u200d/u.test(character)) continue
      const box = range.getBoundingClientRect()
      if (!box.width || !box.height) continue
      found.push({ character, x: box.x, y: box.y, width: box.width, height: box.height, ...inkOf(style.textTransform === 'uppercase' ? character.toUpperCase() : character, `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, box) })
    }
  }
  element.setAttribute('data-store-probe', '')
  return found
}

/**
 * Whether the picture really shows the text of what carries the claim. It takes
 * the screen again with that text made transparent: a character whose own rows
 * or columns change no pixel isn't there to read, whatever hid it or part of it
 * (opacity, colour, a clip, something on top).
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
  const whole = ({ x, y, width: w, height: h, rows, columns }) => {
    const left = Math.round(x * pixelRatio)
    const top = Math.round(y * pixelRatio)
    const inkedRows = new Set()
    const inkedColumns = new Set()
    for (let row = Math.max(0, top - 1); row < Math.min(height, Math.ceil((y + h) * pixelRatio)); row++) {
      for (let column = Math.max(0, left - 1); column < Math.min(width, Math.ceil((x + w) * pixelRatio)); column++) {
        const at = (row * width + column) * 3
        if ([0, 1, 2].some((channel) => Math.abs(shown.data[at + channel] - without.data[at + channel]) > INK)) { inkedRows.add(row - top); inkedColumns.add(column - left) }
      }
    }
    // A pixel either way: letters sit between pixels.
    const enough = (own, inked) => own.filter((n) => inked.has(n) || inked.has(n - 1) || inked.has(n + 1)).length >= Math.floor(own.length * WHOLE)
    return inkedRows.size > 0 && enough(rows, inkedRows) && enough(columns, inkedColumns)
  }
  return parts.flatMap(({ name, characters: all }) => {
    if (!all.length) return [`${name} has no text to see`]
    const missing = all.filter((one) => !whole(one))
    return missing.length ? [`${name} can't be seen: ${missing.length} of ${all.length} characters aren't whole ("${missing.map((one) => one.character).join('').slice(0, 30)}")`] : []
  })
}

/** Everything wrong with the shot on screen, and where its claim is. */
async function problemsOn(page, shot, set, theme) {
  const height = Number(set.size.split('x')[1])
  const { problems, floor } = await page.evaluate(look, { unwanted: UNWANTED, forbidden: FORBIDDEN_TEXT, floor: height - (set.tabBar ? TAB_BAR_PX : 0) })
  await assertTheme(page, theme).catch((error) => problems.push(error.message))
  const { cut, parts, floor: end, sheet } = await page.evaluate(survey, shot.sideways)
  problems.push(...cut)
  const inPixels = (px) => Math.round(px * set.pixelRatio)
  const scaled = ({ x, y, width, height: h, ...rest }) => ({ x: inPixels(x), y: inPixels(y), width: inPixels(width), height: inPixels(h), ...rest,
    ...(rest.lined ? { paintedBottom: paintedBottom(y + h, set.pixelRatio) } : {}) })
  const boxes = { claim: [], pro: [], parts: parts.map(scaled), floor: inPixels(end),
    // Rounded up: a sheet can start between two pixels, and the upper one is the dimmed screen behind it.
    sheet: sheet && { top: Math.ceil(sheet.top * set.pixelRatio - 0.01), radius: inPixels(sheet.radius) } }
  const elements = []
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
  for (const set of sets) for (const theme of themes) for (const account of ['free', 'pro']) {
    const page = await openApp({ account, theme, size: set.size, pixelRatio: set.pixelRatio, tabBar: set.tabBar, routes: routes(set.id, { pro: account === 'pro' }) })
    try {
      // Only scripts/store/sabotage.mjs passes `css`, to prove the checks catch it.
      if (css) await page.addStyleTag({ content: css })
      for (const shot of SHOTS.filter((one) => (one.account ?? 'free') === account)) {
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
            tabBarSpace: set.tabBar ? Math.round(TAB_BAR_PX * set.pixelRatio) : 0, claim: found.claim, pro: found.pro, parts: found.parts, floor: found.floor, sheet: found.sheet, sha256: sha256(png),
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
