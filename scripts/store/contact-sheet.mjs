/**
 * Pictures of a whole set side by side, each 390 px wide as in App Store search.
 * Reads the files back from disk, so it never opens the app.
 *   node scripts/store/contact-sheet.mjs <captures folder> <out.png>
 *   node scripts/store/contact-sheet.mjs --final <finished set> <out.png>
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { readCaptures } from './captures.mjs'
import { SETS, SHOTS, THEMES } from './shots.mjs'

const WIDTH = 390
const GAP = 24
const LABEL = 44

/** Rows of `{ label, paths, width, height }`, where the size is that of the row's files. */
async function sheet(rows, out) {
  const layers = []
  let top = GAP
  for (const { label, paths, width, height: full } of rows) {
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${LABEL}"><text x="0" y="30" font-family="sans-serif" font-size="26" fill="#222">${label}</text></svg>`), left: GAP, top })
    // A single picture, the feature graphic, keeps its size.
    const shown = paths.length > 1 ? WIDTH : width
    const height = Math.round((shown * full) / width)
    for (const [column, path] of paths.entries()) layers.push({ input: await sharp(path).resize(shown, height).toBuffer(), left: GAP + column * (WIDTH + GAP), top: top + LABEL })
    top += LABEL + height + GAP
  }
  await sharp({ create: { width: GAP + SHOTS.length * (WIDTH + GAP), height: top, channels: 3, background: '#b9b9b9' } }).composite(layers).removeAlpha().png().toFile(out)
}

/** All raw captures, a row per size and theme. */
export async function contactSheet(folder, out, options = {}) {
  // A look at any set, uncommitted work included; only the committed set needs a clean one.
  const { captures } = readCaptures(folder, { ...options, requireClean: false })
  await sheet(THEMES.flatMap((theme) => SETS.map((set) => ({
    label: `${theme === 'red' ? 'Red' : 'White'}, ${set.id}, ${set.width}x${set.height}`, width: set.width, height: set.height,
    paths: SHOTS.map((shot) => captures.find((capture) => capture.set === set.id && capture.theme === theme && capture.shot === shot.id).path),
  }))), out)
}

/** The 16 finished images, a row per size and one for the feature graphic. */
export async function finalSheet(folder, out) {
  const { files } = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
  const rows = Map.groupBy(files, ({ file, width, height }) => `${file.split('/')[0]}, ${width}x${height}`)
  await sheet([...rows].map(([label, row]) => ({ label, width: row[0].width, height: row[0].height, paths: row.map(({ file }) => join(folder, file)) })), out)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const final = process.argv[2] === '--final'
  const [folder, out] = process.argv.slice(final ? 3 : 2)
  if (!folder || !out) {
    console.error('Usage: node scripts/store/contact-sheet.mjs [--final] <folder> <out.png>')
    process.exit(1)
  }
  await (final ? finalSheet : contactSheet)(folder, out)
}
