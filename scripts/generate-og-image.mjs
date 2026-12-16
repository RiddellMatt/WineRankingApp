/**
 * Render scripts/og-card.html to public/og-image.png, the 1200×630 image that
 * link previews (iMessage, Slack, social posts) show for decantiwine.com.
 * Run it again after changing the landing page's hero or brand colours.
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const { chromium } = createRequire(import.meta.url)('playwright')
const card = new URL('./og-card.html', import.meta.url)
const out = fileURLToPath(new URL('../public/og-image.png', import.meta.url))

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.goto(card.href, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
const shot = await page.screenshot()
await sharp(shot).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(out)
await browser.close()
console.log(`wrote ${out}`)
