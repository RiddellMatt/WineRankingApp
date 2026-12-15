/**
 * Burgundy “Red” theme previews. The Red app icon's master art is
 * resources/app-icons/red-source.png; `npm run icons:app` builds from it.
 */
import sharp from 'sharp'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const brand = join(root, 'public/brand')
await sharp(join(brand, 'logo-red.svg'))
  .resize(1024, 1024)
  .png()
  .toFile(join(brand, 'logo-red.png'))

await sharp(join(brand, 'logo-red.svg'))
  .resize(512, 512)
  .jpeg({ quality: 90 })
  .toFile(join(brand, 'theme-preview-red.jpg'))

console.log('Red brand assets: logo-red.png, theme-preview-red.jpg')