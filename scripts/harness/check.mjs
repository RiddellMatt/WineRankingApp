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
const running = []
for (const file of files) {
  const { name, check } = await import(new URL(`${file}.mjs`, folder).href)
  if (wanted.length === 0 || wanted.some((asked) => file.includes(asked) || name.includes(asked))) running.push({ title: `${file}: ${name}`, check })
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
if (running.length === 0) {
  failed++
  console.log(`HARNESS_CHECK FAIL no check matches ${wanted.join(', ')}`)
}
console.log(failed ? `HARNESS_CHECK ${failed} failed` : `HARNESS_CHECK ${wanted.length ? '' : 'all '}${running.length} passed`)
process.exitCode = failed ? 1 : 0
