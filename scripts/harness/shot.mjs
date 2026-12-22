/**
 * One screenshot of the cellar in a given state, over index.mjs:
 *   node scripts/harness/shot.mjs --account free --theme white --paywall --out paywall.png
 * Writes the PNG and the page's text beside it. Flags: docs/RENDER_HARNESS.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { openApp, openPaywall, showToast } from './index.mjs'

const { values: flags } = parseArgs({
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
  },
})

const name = [flags.account, flags.theme, flags.size, flags.text, flags.offline && 'offline', flags.tabbar && `tabbar-${flags.tabbar}`, flags.toast && 'toast', flags.paywall && 'paywall']
const out = resolve(flags.out ?? join(tmpdir(), 'decanti-shots', `${name.filter(Boolean).join('-')}.png`))
mkdirSync(dirname(out), { recursive: true })

const page = await openApp({ account: flags.account, theme: flags.theme, size: flags.size, textScale: Number(flags.text), offline: flags.offline, tabBar: flags.tabbar ?? null })
try {
  if (flags.toast) await showToast(page)
  if (flags.paywall) await openPaywall(page)
  await page.screenshot({ path: out })
  writeFileSync(out.replace(/(\.png)?$/, '.txt'), await page.evaluate(() => document.body.innerText))
  console.log(out)
} finally {
  await page.close()
}
