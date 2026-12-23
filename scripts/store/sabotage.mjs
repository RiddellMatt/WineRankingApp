/**
 * Proves the store captures' checks catch what a picture can hide (#514): each
 * case breaks the app with CSS in the page and must fail the run. Needs
 * Playwright, like the captures, and writes only to a temporary folder.
 *   node scripts/store/sabotage.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureAll } from './capture.mjs'
import { SETS } from './shots.mjs'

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
]

const folder = mkdtempSync(join(tmpdir(), 'decanti-sabotage-'))
try {
  for (const [name, css, expected] of CASES) {
    const { failures } = await captureAll(folder, () => {}, { sets: [SETS[0]], themes: ['red'], css })
    const caught = failures.find((failure) => expected.test(failure))
    console.log(`STORE_SABOTAGE ${caught ? 'PASS' : 'FAIL'} ${name}: ${caught ?? `not caught (${failures.length} other problems)`}`)
    if (!caught) process.exitCode = 1
  }
} finally {
  rmSync(folder, { recursive: true, force: true })
}
