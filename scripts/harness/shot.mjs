/**
 * One screenshot of the cellar in a given state, over index.mjs:
 *   node scripts/harness/shot.mjs --account free --theme white --paywall --out paywall.png
 * Writes the PNG and the page's text beside it. Flags: docs/RENDER_HARNESS.md.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { openApp, openPaywall, showToast } from './index.mjs'

const USAGE = `Usage: node scripts/harness/shot.mjs [flags]
  --account guest|free|pro|signed-out   default free
  --theme red|white          default red
  --size 375x667|430x932     default 375x667
  --text <percent>           text size, 87.5 to 150, default 100
  --offline                  a cold start without signal
  --tabbar ios               the iOS tab bar and its inset
  --toast                    an app toast, held up
  --paywall                  the Pro sheet (guest or free)
  --out <file.png>           default: a new temp folder each run
  --help                     show this`

/** Ends the run with one line saying why, and how to use the command. */
function fail(message, usage = true) {
  console.error(`shot: ${message}${usage ? `\n\n${USAGE}` : ''}`)
  process.exit(1)
}

function readFlags() {
  try {
    return parseArgs({
      options: {
        account: { type: 'string', default: 'free' },
        theme: { type: 'string', default: 'red' },
        size: { type: 'string', default: '375x667' },
        text: { type: 'string', default: '100' },
        offline: { type: 'boolean', default: false },
        tabbar: { type: 'string' },
        toast: { type: 'boolean', default: false },
        paywall: { type: 'boolean', default: false },
        out: { type: 'string' },
        help: { type: 'boolean', default: false },
      },
    }).values
  } catch (error) {
    // Node adds advice after the first sentence.
    return fail(error.message.split(/\. |\n/)[0])
  }
}

const flags = readFlags()
if (flags.help) {
  console.log(USAGE)
  process.exit(0)
}

/** openApp's option names that differ from the flags. */
const FLAG_NAMES = { textScale: 'text', tabBar: 'tabbar' }

let page
try {
  page = await openApp({ account: flags.account, theme: flags.theme, size: flags.size, textScale: Number(flags.text), offline: flags.offline, tabBar: flags.tabbar ?? null })
  if (flags.toast) await showToast(page)
  if (flags.paywall) await openPaywall(page)

  const name = [flags.account, flags.theme, flags.size, flags.text, flags.offline && 'offline', flags.tabbar && `tabbar-${flags.tabbar}`, flags.toast && 'toast', flags.paywall && 'paywall']
  // A new folder each run, so runs from other checkouts or branches are never overwritten.
  const out = resolve(flags.out ?? join(mkdtempSync(join(tmpdir(), 'decanti-shot-')), `${name.filter(Boolean).join('-')}.png`))
  const textFile = out.replace(/(\.png)?$/, '.txt')
  mkdirSync(dirname(out), { recursive: true })
  await page.screenshot({ path: out })
  writeFileSync(textFile, await page.evaluate(() => document.body.innerText))
  console.log(`Screenshot: ${out}\nPage text:  ${textFile}`)
} catch (error) {
  await page?.close()
  if (error.option) {
    const flag = `--${FLAG_NAMES[error.option] ?? error.option}`
    const shown = error.option === 'textScale' ? error.message.replace(/not ".*"$/, `not "${flags.text}"`) : error.message
    fail(shown.replace(`Harness: ${error.option}`, flag))
  }
  if (!error.message.startsWith('Harness:')) throw error
  fail(error.message.replace('Harness: ', ''), false)
}
await page.close()
