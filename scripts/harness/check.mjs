/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`. Each check is its own file in scripts/harness/checks/.
 */
import { readdirSync } from 'node:fs'

const folder = new URL('checks/', import.meta.url)
const files = readdirSync(folder).filter((file) => file.endsWith('.mjs')).map((file) => file.replace(/\.mjs$/, '')).sort()

let failed = 0
// `npm run harness:check -- plan toast` runs the checks with "plan" or "toast" in their file name or title.
const wanted = process.argv.slice(2)
const all = await Promise.all(files.map(async (file) => ({ file, ...(await import(new URL(`${file}.mjs`, folder).href)) })))
const matches = ({ file, name }, asked) => file.includes(asked) || name.includes(asked)
const running = all.filter((check) => wanted.length === 0 || wanted.some((asked) => matches(check, asked))).map(({ file, name, check }) => ({ title: `${file}: ${name}`, check }))
// A bare number would match issue numbers in titles; a typo would quietly run less than was asked.
for (const asked of wanted) {
  const why = /^\d+$/.test(asked) ? 'checks have names now, not numbers' : all.some((check) => matches(check, asked)) ? null : 'no check matches it'
  if (why) {
    console.log(`HARNESS_CHECK FAIL "${asked}": ${why}. See scripts/harness/checks/.`)
    process.exit(1)
  }
}
for (const { title, check } of running) {
  try {
    await check()
    console.log(`HARNESS_CHECK PASS ${title}`)
  } catch (error) {
    failed++
    console.log(`HARNESS_CHECK FAIL ${title}\n  ${error.message.replaceAll('\n', '\n  ')}`)
  }
}
console.log(failed ? `HARNESS_CHECK ${failed} failed` : `HARNESS_CHECK ${wanted.length ? '' : 'all '}${running.length} passed`)
process.exitCode = failed ? 1 : 0
