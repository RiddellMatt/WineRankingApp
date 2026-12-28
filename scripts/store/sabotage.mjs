/**
 * Proves the store captures' checks catch what a picture can hide (#514): each
 * case breaks the app with CSS in the page and must fail the run, in the capture
 * or where the finished picture would cut it. Needs Playwright, like the
 * captures, and writes only to a temporary folder.
 *   node scripts/store/sabotage.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureAll } from './capture.mjs'
import { windowOf, windowProblems } from './compose.mjs'
import { LAYOUT } from './direction.mjs'
import { SETS } from './shots.mjs'

/** How far up (CSS px) from the screen's bottom something ends when it ends one pixel past the finished picture's edge. */
const ONE_PAST = (LAYOUT[SETS[0].id].band - LAYOUT[SETS[0].id].skip - 1) / SETS[0].pixelRatio

const CASES = [
  ['a price with visibility hidden', '.wine-price { visibility: hidden !important }', /04-wine.*\.wine-price 1 is hidden/],
  ['notes at opacity 0', '.wine-notes { opacity: 0 !important }', /04-wine.*\.wine-notes 1 is hidden or at opacity 0/],
  ['scores in transparent text', '.score-readout-num { color: transparent !important }', /02-cellar.*score-readout-num 1 can't be seen/],
  ['the paid lock with visibility hidden', '.predicted-score.is-locked { visibility: hidden !important }', /01-menu-scan.*is-locked 1 is hidden/],
  ['wine names with their lower half clipped away', '.wine-name { clip-path: inset(0 0 50% 0) !important }', /02-cellar.*wine-name 1 can't be seen/],
  ['a price with something over its top half', '.wine-price { position: relative } .wine-price::after { content: ""; position: absolute; inset: 0 0 50% 0; background: var(--surface) }', /04-wine.*\.wine-price 1 can't be seen/],
  ['cards that run off the right', '.wine-card { width: calc(100% + 60px) !important; max-width: none !important }', /02-cellar.*a side cuts through/],
  ['producers cut short with "…"', '.wine-winery { max-width: 60px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }', /02-cellar.*is cut short/],
  [
    'an opaque overlay that lets taps through',
    "body::after { content: ''; position: fixed; inset: 0 0 40% 0; background: #000; pointer-events: none; z-index: 2147483647 }",
    /02-cellar.*wine-name 1 can't be seen/,
  ],
  [
    "a bordered button that ends one pixel past the picture's bottom edge (#531)",
    `.menu-result:nth-child(2) .menu-save-btn { position: fixed !important; bottom: ${ONE_PAST}px !important }`,
    /01-menu-scan.*puts the bottom line of <button class="btn ghost small menu-save-btn/,
  ],
  [
    'the same button between two pixels, its border painted past the edge',
    `.menu-result:nth-child(2) .menu-save-btn { position: fixed !important; bottom: ${ONE_PAST + 0.47}px !important; height: 31.8px !important; min-height: 0 !important }`,
    /01-menu-scan.*puts the bottom line of <button class="btn ghost small menu-save-btn/,
  ],
]

const folder = mkdtempSync(join(tmpdir(), 'decanti-sabotage-'))
try {
  for (const [name, css, expected] of CASES) {
    const { captures, failures } = await captureAll(folder, () => {}, { sets: [SETS[0]], themes: ['red'], css })
    for (const capture of captures) failures.push(...windowProblems(capture, windowOf(capture)).map((problem) => `${capture.file}: ${problem}`))
    const caught = failures.find((failure) => expected.test(failure))
    console.log(`STORE_SABOTAGE ${caught ? 'PASS' : 'FAIL'} ${name}: ${caught ?? `not caught (${failures.length} other problems)`}`)
    if (!caught) process.exitCode = 1
  }
} finally {
  rmSync(folder, { recursive: true, force: true })
}
