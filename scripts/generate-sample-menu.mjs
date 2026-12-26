/**
 * Draws the wine list the `menu-scan` simulator flow scans, from the wines in
 * src/screenshot/scannedMenu.ts:  node scripts/generate-sample-menu.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const source = readFileSync(new URL('../src/screenshot/scannedMenu.ts', import.meta.url), 'utf8')
const wines = [...source.matchAll(/^ {2}'(\d{4}) (.+)',$/gm)]
const prices = [46, 52, 58, 44, 61]
const text = (x, y, size, words, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${words}</text>`
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1000" font-family="Liberation Serif, Times New Roman, serif" fill="#1c1614">
  <rect width="1200" height="1000" fill="#faf6ee"/>
  ${text(600, 150, 72, 'Wine List', 'text-anchor="middle" font-weight="bold"')}
  ${wines.map(([, year, name], i) => text(110, 330 + i * 120, 46, `${year} ${name}`) + text(1090, 330 + i * 120, 46, `$${prices[i]}`, 'text-anchor="end"')).join('\n  ')}
</svg>`
const { size } = await sharp(Buffer.from(svg)).jpeg({ quality: 80, mozjpeg: true }).toFile(fileURLToPath(new URL('./fixtures/sample-menu.jpg', import.meta.url)))
console.log(`scripts/fixtures/sample-menu.jpg: ${wines.length} wines, ${Math.round(size / 1024)} KB`)
