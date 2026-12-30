/**
 * The home page's app pictures, site/home/*.webp, cut from the store captures of the
 * real app. Only the website ships them (vite.config.ts), so the app doesn't grow.
 *
 *   npm run store:screenshots   # writes store-captures/
 *   node scripts/site-shots.mjs # or pass another captures folder
 *
 * A picture is only ever cropped: nothing in it is redrawn. `from` and `to` are the top
 * and bottom edges in the capture's own pixels (1206 wide). None reaches the strip at
 * the bottom where the phone draws its tab bar.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const SHOTS = [
  { name: 'cellar', capture: 'red/02-cellar', from: 0, to: 2430 },
  { name: 'wine-list', capture: 'white/01-menu-scan', from: 0, to: 1917 },
  // From the sheet's top edge, without the blurred cellar behind it.
  { name: 'wine', capture: 'red/04-wine', from: 421, to: 2140 },
  { name: 'passport', capture: 'red/05-passport', from: 0, to: 1494 },
  { name: 'friends', capture: 'white/03-friends', from: 0, to: 2056 },
]

const captures = process.argv[2] ?? fileURLToPath(new URL('../store-captures', import.meta.url))
const out = fileURLToPath(new URL('../site/home', import.meta.url))
mkdirSync(out, { recursive: true })
for (const { name, capture, from, to } of SHOTS) {
  const file = join(captures, 'ios-6.3', `${capture}.png`)
  const { width } = await sharp(file).metadata()
  const { size, height } = await sharp(file)
    .extract({ left: 0, top: from, width, height: to - from })
    .resize({ width: 900 })
    .webp({ quality: 82 })
    .toFile(join(out, `${name}.webp`))
  console.log(`site/home/${name}.webp 900x${height} ${Math.round(size / 1024)} KB`)
}
