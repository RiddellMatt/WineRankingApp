/**
 * Rebuilds the store screenshots (#514):
 *   npm run store:screenshots
 *     [-- --out <folder>]   raw captures, not committed (default store-captures/)
 *     [-- --set <folder>]   the finished set (default docs/store/screenshots/, committed)
 *     [-- --compose-only]   the finished set again, from captures already there
 * It captures the real app, then puts each screen under its caption. Each folder
 * is replaced only when everything in it passed; otherwise the last good one
 * stays. Guide: docs/store/SCREENSHOTS.md.
 */
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { commitOf, replaceFolder, uncommitted } from './store/folders.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const COMMITTED = join(ROOT, 'docs/store/screenshots')
const { values } = parseArgs({ options: { out: { type: 'string', default: join(ROOT, 'store-captures') }, set: { type: 'string', default: COMMITTED }, 'compose-only': { type: 'boolean', default: false } } })
const out = resolve(values.out)
const set = resolve(values.set)
const partialOut = `${out}.partial-${process.pid}`
const partialSet = `${set}.partial-${process.pid}`
/** What the command itself writes says nothing about the code it ran from. */
const changes = () => uncommitted(ROOT, [out, set, COMMITTED, partialOut, partialSet])

function stop(message, kept = 'Nothing was written.') {
  console.error(`store:screenshots: ${message}\n${kept}`)
  process.exitCode = 1
}
/** The finished folder replaces the old one, so never point it at something else. */
const isOther = (folder, mark) => existsSync(folder) && readdirSync(folder).length > 0 && !existsSync(join(folder, mark))

async function capture() {
  const { captureAll } = await import('./store/capture.mjs')
  const { contactSheet } = await import('./store/contact-sheet.mjs')
  const commit = commitOf(ROOT)
  const before = changes()
  const { captures, failures } = await captureAll(partialOut)
  if (failures.length) return stop(`${failures.length} problem(s), listed above.`)
  // Looked at on both sides of the run: an edit halfway counts too.
  const clean = before.length === 0 && changes().length === 0 && commitOf(ROOT) === commit
  writeFileSync(join(partialOut, 'captures.json'), `${JSON.stringify({ commit, clean, captures })}\n`)
  await contactSheet(partialOut, join(partialOut, 'contact-sheet.png'), { commit })
  replaceFolder(partialOut, out)
  console.log(`STORE_CAPTURE all ${captures.length} passed: ${out}`)
}

async function run() {
  if (out === set) return stop('--out and --set must be two folders')
  if (isOther(out, 'captures.json')) return stop(`${out} has other files in it; pick a new folder`)
  if (isOther(set, 'manifest.json')) return stop(`${set} has other files in it; pick a new folder`)
  // The committed set must say which commit made it. A trial set elsewhere needn't.
  const official = set === COMMITTED
  const changed = changes()
  if (official && changed.length) return stop(`commit your changes first (${changed.slice(0, 3).join(', ')}), or try them with -- --set <folder>`)
  if (!values['compose-only']) await capture()
  if (process.exitCode) return
  const { compose } = await import('./store/compose.mjs')
  const { finalSheet } = await import('./store/contact-sheet.mjs')
  const failures = await compose(out, partialSet, { requireClean: official })
  if (failures.length) return stop(`${failures.length} problem(s), listed above.`, 'The finished set was left as it was.')
  await finalSheet(partialSet, join(out, 'final-sheet.png'))
  replaceFolder(partialSet, set)
  console.log(`STORE_IMAGE all 16 passed: ${set}\nLook at them together: ${join(out, 'final-sheet.png')}`)
}

try {
  await run()
} catch (error) {
  if (/Cannot find module '.*playwright'/.test(error.message)) stop("Playwright isn't installed. Run: npm install -g playwright && npx playwright install chromium")
  else if (/vite\.js build/.test(error.message)) stop('the app did not build; the reason is above.')
  else stop(error.message)
} finally {
  rmSync(partialOut, { recursive: true, force: true })
  rmSync(partialSet, { recursive: true, force: true })
}
