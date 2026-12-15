/**
 * Generates iOS App Icon sets, Android launcher PNGs, and web icons from
 * resources/app-icons/white-source.png and red-source.png. iOS sets also get
 * dark (the Red art) and tinted (tinted-source.png, greyscale) appearances.
 * Writes resources/app-icons/size-check.png: every icon at 180/120/60/40px,
 * masked like iOS, so small-size legibility can be checked at a glance.
 */
import sharp from 'sharp'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const whiteSrc = join(root, 'resources/app-icons/white-source.png')
const navySrc = join(root, 'resources/app-icons/navy-source.jpg')
const redSrc = join(root, 'resources/app-icons/red-source.png')
const tintedSrc = join(root, 'resources/app-icons/tinted-source.png')
const sizeCheck = join(root, 'resources/app-icons/size-check.png')

const iosWhite = join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset')
const iosNavy = join(root, 'ios/App/App/Assets.xcassets/AppIconNavy.appiconset')
const webIcons = join(root, 'public/icons')
const brand = join(root, 'public/brand')

const androidDensities = {
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
}

/** Adaptive foreground canvas is 108dp. Artwork stays inside the 66dp safe zone. */
const androidAdaptive = {
  mdpi: 108,
  hdpi: 162,
  xhdpi: 216,
  xxhdpi: 324,
  xxxhdpi: 432,
}

/** One 1024px image per appearance: any, dark, tinted (iOS 18+). */
function iosContents(any, dark, tinted) {
  const image = (filename, appearance) => ({
    ...(appearance ? { appearances: [{ appearance: 'luminosity', value: appearance }] } : {}),
    filename,
    idiom: 'universal',
    platform: 'ios',
    size: '1024x1024',
  })
  return JSON.stringify(
    {
      images: [image(any), image(dark, 'dark'), image(tinted, 'tinted')],
      info: { author: 'xcode', version: 1 },
    },
    null,
    2,
  )
}

/** Contact sheet: each source at iOS sizes with the rounded-square mask. */
async function writeSizeCheck(sources, outPath) {
  const sizes = [180, 120, 60, 40]
  const gap = 20
  const rowH = 180 + gap * 2
  const width = sizes.reduce((sum, s) => sum + s + gap, gap)
  const tiles = []
  for (const [row, src] of sources.entries()) {
    let left = gap
    for (const size of sizes) {
      const r = Math.round(size * 0.225)
      const mask = Buffer.from(
        `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}"/></svg>`,
      )
      const input = await sharp(src)
        .rotate()
        .resize(size, size, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer()
      tiles.push({ input, left, top: row * rowH + gap + (180 - size) / 2 })
      left += size + gap
    }
  }
  await sharp({
    create: { width, height: rowH * sources.length, channels: 4, background: '#7a7a7a' },
  })
    .composite(tiles)
    .png()
    .toFile(outPath)
}

async function square1024(src, outPath) {
  await sharp(src).rotate().resize(1024, 1024, { fit: 'cover' }).png().toFile(outPath)
}

async function androidSet(src, baseName) {
  for (const [folder, size] of Object.entries(androidDensities)) {
    const dir = join(root, `android/app/src/main/res/mipmap-${folder}`)
    mkdirSync(dir, { recursive: true })
    const png = await sharp(src).rotate().resize(size, size, { fit: 'cover' }).png().toBuffer()
    await sharp(png).toFile(join(dir, `${baseName}.png`))
    if (baseName === 'ic_launcher') {
      await sharp(png).toFile(join(dir, 'ic_launcher_round.png'))
    }
  }
}

async function androidAdaptiveForeground(src, baseName) {
  for (const [folder, size] of Object.entries(androidAdaptive)) {
    const dir = join(root, `android/app/src/main/res/mipmap-${folder}`)
    mkdirSync(dir, { recursive: true })
    const inner = Math.round(size * (66 / 108))
    const artwork = await sharp(src).rotate().resize(inner, inner, { fit: 'cover' }).png().toBuffer()
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: artwork, gravity: 'centre' }])
      .png()
      .toFile(join(dir, `${baseName}.png`))
  }
}

mkdirSync(iosWhite, { recursive: true })
mkdirSync(iosNavy, { recursive: true })
mkdirSync(webIcons, { recursive: true })
mkdirSync(brand, { recursive: true })

const alternateIconSrc = existsSync(redSrc) ? redSrc : navySrc

// Default (White) icon: dark appearance uses the Red art.
await square1024(whiteSrc, join(iosWhite, 'AppIcon-512@2x.png'))
await square1024(alternateIconSrc, join(iosWhite, 'AppIcon-Dark-1024.png'))
await square1024(tintedSrc, join(iosWhite, 'AppIcon-Tinted-1024.png'))
writeFileSync(
  join(iosWhite, 'Contents.json'),
  iosContents('AppIcon-512@2x.png', 'AppIcon-Dark-1024.png', 'AppIcon-Tinted-1024.png'),
)

// Alternate (Red) icon: already dark, so it is its own dark appearance.
await square1024(alternateIconSrc, join(iosNavy, 'AppIconNavy-1024.png'))
await square1024(tintedSrc, join(iosNavy, 'AppIconNavy-Tinted-1024.png'))
writeFileSync(
  join(iosNavy, 'Contents.json'),
  iosContents('AppIconNavy-1024.png', 'AppIconNavy-1024.png', 'AppIconNavy-Tinted-1024.png'),
)

await androidSet(whiteSrc, 'ic_launcher')
await androidSet(alternateIconSrc, 'ic_launcher_navy')
await androidAdaptiveForeground(whiteSrc, 'ic_launcher_foreground')
await androidAdaptiveForeground(alternateIconSrc, 'ic_launcher_navy_foreground')

for (const [name, size, src] of [
  ['pwa-192.png', 192, whiteSrc],
  ['pwa-512.png', 512, whiteSrc],
  ['apple-touch-icon.png', 180, whiteSrc],
  ['pwa-192-navy.png', 192, alternateIconSrc],
  ['pwa-512-navy.png', 512, alternateIconSrc],
  ['apple-touch-icon-navy.png', 180, alternateIconSrc],
]) {
  await sharp(src).rotate().resize(size, size, { fit: 'cover' }).png().toFile(join(webIcons, name))
}

await sharp(whiteSrc).rotate().resize(256, 256, { fit: 'cover' }).jpeg({ quality: 88 }).toFile(join(brand, 'app-icon-white-preview.jpg'))
await sharp(alternateIconSrc)
  .rotate()
  .resize(256, 256, { fit: 'cover' })
  .jpeg({ quality: 88 })
  .toFile(join(brand, 'app-icon-red-preview.jpg'))

await writeSizeCheck([whiteSrc, alternateIconSrc, tintedSrc], sizeCheck)

console.log('App icons generated. Check resources/app-icons/size-check.png at 40px.')
