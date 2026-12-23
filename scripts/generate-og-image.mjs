/**
 * Render scripts/og-card.html to public/og-image.png, the 1200×630 image that
 * link previews (iMessage, Slack, social posts) show for decantiwine.com.
 * Run it again after changing the landing page's hero or brand colours. Pass a
 * path to write somewhere else and compare first.
 *
 * Palette quality stays at 100: at 90 the encoder shares one red between the
 * phone's dots and the icon's glass, and which red changes with the layout.
 */
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

// Playwright is installed globally, not in package.json (docs/RENDER_HARNESS.md).
const { chromium } = createRequire(import.meta.url)(join(execSync('npm root -g').toString().trim(), 'playwright'))
const card = new URL('./og-card.html', import.meta.url)
const out = process.argv[2] ?? fileURLToPath(new URL('../public/og-image.png', import.meta.url))

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.goto(card.href, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
const shot = await page.screenshot()
await sharp(shot).png({ compressionLevel: 9, palette: true, quality: 100 }).toFile(out)
await browser.close()
console.log(`wrote ${out}`)
