/**
 * All raw captures on one picture, a row per size and theme, each 390 px wide as
 * in App Store search. Reads the captures back from disk, so it never opens the app.
 *   node scripts/store/contact-sheet.mjs <captures folder> <out.png>
 */
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { readCaptures } from './captures.mjs'
import { SETS, SHOTS, THEMES } from './shots.mjs'

const WIDTH = 390
const GAP = 24
const LABEL = 44

export async function contactSheet(folder, out) {
  // A look at any set, uncommitted work included; only the compose step needs a clean one.
  const { captures } = readCaptures(folder, { requireClean: false })
  const layers = []
  let top = GAP
  for (const theme of THEMES) for (const set of SETS) {
    const label = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${LABEL}"><text x="0" y="30" font-family="sans-serif" font-size="26" fill="#222">${theme === 'red' ? 'Red' : 'White'}, ${set.id}, ${set.width}x${set.height}</text></svg>`
    layers.push({ input: Buffer.from(label), left: GAP, top })
    const height = Math.round((WIDTH * set.height) / set.width)
    for (const [column, shot] of SHOTS.entries()) {
      const { path } = captures.find((capture) => capture.set === set.id && capture.theme === theme && capture.shot === shot.id)
      layers.push({ input: await sharp(path).resize(WIDTH, height).toBuffer(), left: GAP + column * (WIDTH + GAP), top: top + LABEL })
    }
    top += LABEL + height + GAP
  }
  await sharp({ create: { width: GAP + SHOTS.length * (WIDTH + GAP), height: top, channels: 3, background: '#b9b9b9' } }).composite(layers).removeAlpha().png().toFile(out)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, out] = process.argv.slice(2)
  if (!folder || !out) {
    console.error('Usage: node scripts/store/contact-sheet.mjs <captures folder> <out.png>')
    process.exit(1)
  }
  await contactSheet(folder, out)
}
