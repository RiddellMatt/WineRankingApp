/**
 * Rebuilds the store screenshots' raw captures (#514):
 *   npm run store:screenshots [-- --out <folder>]
 * Writes store-captures/ (not committed): 30 PNGs, captures.json and a contact
 * sheet, only if every check passed; otherwise the last good set stays as it was.
 * Captions and backgrounds come next, once Matt has picked a direction:
 * docs/store/SCREENSHOTS.md.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(parseArgs({ options: { out: { type: 'string', default: join(ROOT, 'store-captures') } } }).values.out)
const partial = `${out}.partial-${process.pid}`

function stop(message) {
  console.error(`store:screenshots: ${message}\nNothing was written.`)
  process.exitCode = 1
}
const git = (...args) => execFileSync('git', args, { cwd: ROOT }).toString().trim()

async function run() {
  // The finished set replaces this folder, so never point it at something else.
  if (existsSync(out) && readdirSync(out).length > 0 && !existsSync(join(out, 'captures.json'))) return stop(`${out} has other files in it; pick a new folder`)
  const { captureAll } = await import('./store/capture.mjs')
  const { contactSheet } = await import('./store/contact-sheet.mjs')
  const { captures, failures } = await captureAll(partial)
  if (failures.length) return stop(`${failures.length} problem(s), listed above.`)
  writeFileSync(join(partial, 'captures.json'), `${JSON.stringify({ commit: git('rev-parse', 'HEAD'), clean: git('status', '--porcelain') === '', captures }, null, 2)}\n`)
  await contactSheet(partial, join(partial, 'contact-sheet.png'))
  rmSync(out, { recursive: true, force: true })
  renameSync(partial, out)
  console.log(`STORE_CAPTURE all ${captures.length} passed: ${out}\nNo direction is picked yet, so there is no composed set (docs/store/SCREENSHOTS.md).`)
}

try {
  await run()
} catch (error) {
  if (/Cannot find module '.*playwright'/.test(error.message)) stop("Playwright isn't installed. Run: npm install -g playwright && npx playwright install chromium")
  else if (/vite\.js build/.test(error.message)) stop('the app did not build; the reason is above.')
  else stop(error.message)
} finally {
  rmSync(partial, { recursive: true, force: true })
}
