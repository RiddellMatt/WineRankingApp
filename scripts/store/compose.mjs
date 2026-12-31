/**
 * Makes the finished store images (#514) from the raw captures: a second
 * Chromium page draws the label and its caption, and the capture's own pixels go
 * below it untouched. It never opens the app. Every check fails the run, so a
 * picture that breaks a store rule or cuts what its caption is about is never
 * written. The look is in direction.mjs; the guide is docs/store/SCREENSHOTS.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { loadPlaywright } from '../harness/index.mjs'
import { pngProblems, readCaptures, sha256 } from './captures.mjs'
import { BAND, COLOURS, FEATURE, LAYOUT, LINES, NAME, NOTE, SKIP, TYPE, themeOf } from './direction.mjs'
import { SETS, SHOTS } from './shots.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
/** The limits in #514's criteria 5 to 8, as shares of the image. */
const MIN_TYPE = 0.064
/** The note under a caption: small, but still read on a phone. */
const MIN_NOTE = 0.028
const MAX_BLOCK = 0.2
const MIN_EDGE = 0.04
const MIN_CONTRAST = 4.5
/** Play allows 140 characters of alt text. */
const MAX_ALT = 140
/** Less of a card than this at an edge (CSS px) looks like a stray line. */
const MIN_CARD = 4

/** Every finished file, in store order. */
export const FILES = [
  ...SETS.flatMap((set) => SHOTS.map((shot) => ({
    file: `${set.id}/${shot.id}.png`, set: set.id, shot: shot.id, account: shot.account, theme: themeOf(shot.id), width: set.width, height: set.height,
    caption: shot.caption, lines: LINES[shot.id], ...(shot.note ? { note: shot.note } : {}), ...(set.id === 'play' ? { alt: shot.alt } : {}),
  }))),
  { file: `play/${FEATURE.id}.png`, set: 'play', shot: FEATURE.id, theme: 'white', width: FEATURE.width, height: FEATURE.height, caption: SHOTS[0].caption, lines: FEATURE.lines, alt: FEATURE.alt },
]

/** What is wrong with the words before anything is drawn. */
export function wordProblems({ caption, lines, alt, set, shot, account, note }) {
  const problems = []
  // A Pro account shows no "Pro" markers, so the picture has to say it (App Review guideline 2.3.2).
  if (account === 'pro' && !/Decanti Pro/.test(note ?? '')) problems.push('is a Pro account without a note that says what needs Decanti Pro')
  if (lines.join(' ') !== caption) problems.push(`has the caption "${lines.join(' ')}", not "${caption}"`)
  if (shot !== FEATURE.id && lines.length > 2) problems.push(`has a caption of ${lines.length} lines`)
  if (set === 'play' && (!alt || alt.length > MAX_ALT || /^(photo|image) of/i.test(alt))) problems.push(`needs alt text of 1 to ${MAX_ALT} characters that doesn't start with "photo of" or "image of"`)
  return problems
}

const bandOf = (set, shot) => BAND[`${set}/${shot}`] ?? LAYOUT[set].band

/**
 * Which part of a capture is in the picture, and where: rows `from` to `to` of
 * the file, at `top` of the picture. A sheet starts at its own top edge, so what
 * it dims behind it is left out; if it is shorter than the space, the label is taller.
 */
export function windowOf(capture) {
  const band = bandOf(capture.set, capture.shot)
  const skip = SKIP[`${capture.set}/${capture.shot}`] ?? LAYOUT[capture.set].skip
  const from = capture.sheet ? capture.sheet.top : skip
  const top = Math.max(band, capture.sheet?.top ?? 0)
  return { from, to: from + capture.height - top, top, radius: capture.sheet?.radius ?? 0 }
}

/** What the picture would cut or lose of the capture. */
export function windowProblems(capture, { from, to, top }) {
  const problems = []
  if (to > capture.height) problems.push(`needs ${to - capture.height}px more than the capture has`)
  // Android's dock, or the empty space where the iPhone's tab bar goes. A sheet covers either.
  if (to > (capture.sheet ? capture.height : Math.min(capture.floor, capture.height - capture.tabBarSpace))) problems.push('reaches the tab bar at the bottom of the capture')
  if (top / capture.height > MAX_BLOCK) problems.push(`gives the label ${percent(top / capture.height)} of the image, over ${percent(MAX_BLOCK)}`)
  for (const kind of ['claim', 'pro']) for (const box of capture[kind]) {
    if (box.x < 0 || box.x + box.width > capture.width || box.y < from || box.y + box.height > to) problems.push(`doesn't show all of a ${kind} box at y ${box.y} to ${box.y + box.height} (the picture has ${from} to ${to})`)
  }
  const least = MIN_CARD * capture.pixelRatio
  for (const { y, height, what, card, lined, paintedBottom } of capture.parts) for (const edge of [from, to]) {
    // Rounding moves a letter's box by a pixel; a card's line is one pixel, so there it counts.
    const slack = card ? 0 : 1
    // A card that ends about where the picture does leaves its bottom border as a line along the edge, or slices it.
    if (card && edge === to && y < to - least && Math.abs(y + height - to) < least) problems.push(`puts the bottom line of ${what} on the bottom edge`)
    // A bottom border may not be painted on the edge or past it: the pixel of slack below is for letters, and slices a border.
    // `y + height` can end above where the border is painted, so `paintedBottom` decides; further past, it is a cut.
    if (lined && edge === to && y < to && paintedBottom >= to && y + height <= to + slack) problems.push(`puts the bottom line of ${what} on the bottom edge`)
    if (y >= edge - slack || y + height <= edge + slack) continue
    if (!card) problems.push(`cuts through ${what} at the ${edge === from ? 'top' : 'bottom'}`)
    else if ((edge === to ? edge - y : y + height - edge) < least) problems.push(`leaves only a line of ${what} at the ${edge === from ? 'top' : 'bottom'}`)
  }
  return problems
}

const percent = (share) => `${(share * 100).toFixed(1)}%`
const luminance = ([r, g, b]) => {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * x + 0.7152 * y + 0.0722 * z
}
/** WCAG contrast of two [r, g, b] colours. */
export function contrast(one, other) {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

/**
 * Measures the caption in the finished pixels. `shown` and `without` are the same
 * picture with and without its text: what differs is the text. Contrast is the
 * text's colour against every pixel behind it, so the worst one counts.
 */
export function captionFacts(shown, without, { width, height }, colour) {
  let [left, top, right, bottom, solid] = [width, height, -1, -1, 0]
  for (let at = 0; at < width * height; at++) {
    const [r, g, b] = [at * 3, at * 3 + 1, at * 3 + 2]
    if (shown[r] === without[r] && shown[g] === without[g] && shown[b] === without[b]) continue
    const x = at % width
    const y = Math.floor(at / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    if (shown[r] === colour[0] && shown[g] === colour[1] && shown[b] === colour[2]) solid++
  }
  let least = Infinity
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const at = (y * width + x) * 3
    least = Math.min(least, contrast(colour, [without[at], without[at + 1], without[at + 2]]))
  }
  return { left, top, right: right + 1, bottom: bottom + 1, solid, contrast: least }
}

/** Why a measured caption breaks the spec, or nothing. `block` is the height of the label it stands on. */
export function captionProblems({ left, top, right, bottom, solid, contrast: ratio, size, lines }, { width, height, block }, wanted) {
  if (!solid) return ['has no caption in its colour']
  const problems = []
  if (lines !== wanted) problems.push(`breaks its caption into ${lines} lines, not ${wanted}`)
  if (size !== null && size < MIN_TYPE * width) problems.push(`has ${size}px type, under ${percent(MIN_TYPE)} of the width`)
  if (ratio < MIN_CONTRAST) problems.push(`has a contrast of ${ratio.toFixed(2)}, under ${MIN_CONTRAST}`)
  if (left < MIN_EDGE * width || width - right < MIN_EDGE * width || top < MIN_EDGE * height) problems.push(`has its caption within ${percent(MIN_EDGE)} of an edge (${left}, ${top}, ${right}, ${bottom})`)
  if (bottom > block) problems.push('has a caption that runs off its label')
  return problems
}

/**
 * Why the note under a caption can't be read, or nothing. `measured` is the note
 * alone, from captionFacts; `box` is where the page puts it.
 */
export function noteProblems(measured, box, { width, block }) {
  if (!measured.solid) return ["has a note that can't be seen"]
  const problems = []
  if (box.size < MIN_NOTE * width) problems.push(`has a ${box.size}px note, under ${percent(MIN_NOTE)} of the width`)
  if (measured.contrast < MIN_CONTRAST) problems.push(`has a note with a contrast of ${measured.contrast.toFixed(2)}, under ${MIN_CONTRAST}`)
  if (box.bottom > block) problems.push('has a note that runs off its label')
  return problems
}

const dataUrl = (path, type) => `data:${type};base64,${readFileSync(join(ROOT, path)).toString('base64')}`
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

/** The page behind one picture: the label, its caption, and nothing of the app. */
function pageFor({ shot, set, width, height, lines, note }) {
  const feature = shot === FEATURE.id
  const { left, size } = feature ? FEATURE : LAYOUT[set]
  const band = feature ? height : bandOf(set, shot)
  const { wordmark } = FEATURE
  return `<!doctype html><style>
@font-face { font-family: Display; src: url(${dataUrl('public/fonts/plus-jakarta-sans-latin-wght-normal.woff2', 'font/woff2')}); font-weight: 200 800 }
body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; position: relative; background: ${COLOURS.band} }
#caption { position: absolute; left: ${left}px; top: 0; height: ${band}px; display: flex; flex-direction: column; justify-content: center; white-space: nowrap;
  font: ${TYPE.weight} ${size}px/${TYPE.lineHeight} Display; letter-spacing: ${TYPE.letterSpacing}; color: ${COLOURS.caption} }
#caption:has(#note) { box-sizing: border-box; padding-top: ${NOTE.drop}em }
#note { margin-top: ${NOTE.gap / NOTE.size}em; font-size: ${NOTE.size}em; font-weight: ${NOTE.weight}; letter-spacing: 0 }
#mark { position: absolute; inset: 0 auto 0 0; width: ${FEATURE.split}px; background: linear-gradient(${COLOURS.tint}, ${COLOURS.tint}), ${COLOURS.page} }
#mark img { position: absolute; left: ${wordmark.left}px; top: 50%; translate: 0 -50%; width: ${wordmark.width}px }
</style>${feature ? `<div id="mark"><img src="${dataUrl(wordmark.file, 'image/png')}"></div>` : ''}<div id="caption">${lines.map((line) => `<span>${escape(line)}</span>`).join('')}${note ? `<small id="note">${escape(note)}</small>` : ''}</div>`
}

const raw = (input) => sharp(input).removeAlpha().raw().toBuffer()

/** The part of a capture that is shown, as a layer for sharp, with a sheet's round corners. */
async function appLayer({ path, width }, { from, to, radius }) {
  const cut = sharp(path).extract({ left: 0, top: from, width, height: to - from })
  if (!radius) return cut.png().toBuffer()
  // A pixel more than the sheet's own corner, so none of the dimmed screen shows along it.
  const r = radius + 1
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${to - from}"><path d="M0 ${to - from}V${r}A${r} ${r} 0 0 1 ${r} 0H${width - r}A${r} ${r} 0 0 1 ${width} ${r}V${to - from}Z" fill="#fff"/></svg>`
  return cut.ensureAlpha().composite([{ input: Buffer.from(mask), blend: 'dest-in' }]).png().toBuffer()
}

/** Whether the finished pixels are the capture's own, byte for byte, apart from a sheet's two round corners. */
export function holdsCapture(finished, capture, { width }, { from, to, top, radius }) {
  for (let row = 0; row < to - from; row++) {
    const side = row <= radius ? radius + 1 : 0
    const at = ((top + row) * width + side) * 3
    const own = ((from + row) * width + side) * 3
    const length = (width - 2 * side) * 3
    if (finished.compare(capture, own, own + length, at, at + length) !== 0) return false
  }
  return true
}

/**
 * Writes the finished set into `folder` from the captures in `from`. Returns every
 * problem found; the folder is only worth keeping when there are none.
 */
export async function compose(from, folder, { report = console.log, ...read } = {}) {
  const { commit, clean, captures } = readCaptures(from, read)
  const failures = []
  const files = []
  const browser = await loadPlaywright().chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] })
  try {
    for (const entry of FILES) {
      const { file, set, shot, theme, width, height, caption, lines, note, alt } = entry
      const problems = wordProblems(entry)
      const feature = shot === FEATURE.id
      const capture = captures.find((one) => one.set === set && one.theme === theme && one.shot === shot)
      const view = feature ? null : windowOf(capture)
      if (view) problems.push(...windowProblems(capture, view))
      let facts = ''
      if (!problems.length) {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
        await page.setContent(pageFor(entry), { waitUntil: 'load' })
        const drawn = await page.evaluate(async () => {
          await document.fonts.ready
          const text = document.getElementById('caption')
          const captionLines = [...text.querySelectorAll('span')]
          const small = document.getElementById('note')
          const tops = new Set(captionLines.flatMap((line) => [...line.getClientRects()]).map((box) => Math.round(box.top)))
          return { note: small && { text: small.textContent, size: parseFloat(getComputedStyle(small).fontSize), bottom: small.getBoundingClientRect().bottom, colour: getComputedStyle(small).color.match(/\d+/g).slice(0, 3).map(Number) }, text: captionLines.map((line) => line.textContent).join(' '), lines: tops.size, size: parseFloat(getComputedStyle(text).fontSize), font: [...document.fonts].every((font) => font.status === 'loaded'), colour: getComputedStyle(text).color.match(/\d+/g).slice(0, 3).map(Number) }
        })
        if (drawn.text !== caption) problems.push(`shows the caption "${drawn.text}"`)
        if ((drawn.note?.text ?? null) !== (note ?? null)) problems.push(`shows the note "${drawn.note?.text ?? ''}"`)
        if (!drawn.font) problems.push("didn't load the caption's font")
        const layer = view ? [{ input: await appLayer(capture, view), left: 0, top: view.top }] : []
        const picture = async () => sharp(await sharp(await page.screenshot()).composite(layer).png().toBuffer()).removeAlpha().png({ compressionLevel: 9, palette: false }).toBuffer()
        const png = await picture()
        const finished = await raw(png)
        const block = view?.top ?? height
        if (drawn.note) {
          await page.addStyleTag({ content: '#note { visibility: hidden !important }' })
          problems.push(...noteProblems(captionFacts(finished, await raw(await picture()), { width, height }, drawn.note.colour), drawn.note, { width, block }))
        }
        await page.addStyleTag({ content: '#caption { color: transparent !important }' })
        const without = await raw(await picture())
        await page.close()

        const measured = captionFacts(finished, without, { width, height }, drawn.colour)
        problems.push(
          ...captionProblems({ ...measured, lines: drawn.lines, size: feature ? null : drawn.size }, { width, height, block }, lines.length),
          ...pngProblems(png, { width, height }),
        )
        if (feature && measured.left < FEATURE.split) problems.push('has its caption over the wordmark')
        if (view && !holdsCapture(finished, await raw(capture.path), { width }, view)) problems.push("doesn't hold the capture's own pixels")
        facts = `: type ${percent(drawn.size / width)} of the width, ${drawn.lines} lines, contrast ${measured.contrast.toFixed(2)}, text ${percent(((measured.right - measured.left) * (measured.bottom - measured.top)) / (width * height))} of the image${view ? `, label ${percent(view.top / height)}` : ''}, nearest edge ${percent(Math.min(measured.left / width, 1 - measured.right / width, measured.top / height))}, ${Math.round(png.length / 1024)} KB`
        mkdirSync(dirname(join(folder, file)), { recursive: true })
        writeFileSync(join(folder, file), png)
        files.push({ file, commit, theme, width, height, caption, ...(note ? { note } : {}), ...(alt ? { alt } : {}), sha256: sha256(png) })
      }
      report(`STORE_IMAGE ${problems.length ? 'FAIL' : 'PASS'} ${file}${facts}${problems.map((problem) => `\n  ${problem}`).join('')}`)
      failures.push(...problems.map((problem) => `${file}: ${problem}`))
    }
  } finally {
    await browser.close()
  }
  if (!failures.length) writeFileSync(join(folder, 'manifest.json'), `${JSON.stringify({ direction: NAME, clean, files }, null, 2)}\n`)
  return failures
}
