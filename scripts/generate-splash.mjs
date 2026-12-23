/**
 * Native launch screens: the Decanti wordmark centred on a flat colour, light
 * and dark, following the phone's light/dark setting.
 *
 * Nothing here is a full-screen bitmap, so nothing can stretch or be cropped:
 * the layout lives in LaunchScreen.storyboard (iOS) and in Android's own splash
 * (values/styles.xml). AppLaunchOverlay draws the same wordmark at the same size
 * (.app-launch-logo in src/index.css); scripts/launch-screen.test.ts keeps them
 * in step, and scripts/harness/launch.mjs renders them side by side.
 */
import sharp from 'sharp'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const VARIANTS = {
  light: { background: '#ffffff', wordmark: 'wordmark-light.png' },
  dark: { background: '#12080c', wordmark: 'wordmark-red.png' },
}

/** The widest the launch screen draws it, in points (LaunchScreen.storyboard). */
const IOS_MAX_WIDTH = 448
/** Android draws the splash icon on a 288dp square and shows a 192dp circle of it. */
const ANDROID_ICON = 288
/** The widest wordmark whose corners stay inside that circle, in dp. */
const ANDROID_MARK_WIDTH = 176
const ANDROID_SCALE = 4 // xxxhdpi; Android scales it down for the rest.

const wordmark = (variant, width) =>
  sharp(join(root, 'public/brand', VARIANTS[variant].wordmark)).resize({ width }).png()

const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
const info = { version: 1, author: 'xcode' }
const appearance = (variant) =>
  variant === 'dark' ? { appearances: [{ appearance: 'luminosity', value: 'dark' }] } : {}

async function writeIos() {
  const assets = join(root, 'ios/App/App/Assets.xcassets')

  const images = join(assets, 'LaunchWordmark.imageset')
  rmSync(images, { recursive: true, force: true })
  mkdirSync(images, { recursive: true })
  const entries = []
  for (const variant of Object.keys(VARIANTS)) {
    for (const scale of [2, 3]) {
      const filename = `launch-wordmark-${variant}@${scale}x.png`
      await wordmark(variant, IOS_MAX_WIDTH * scale).toFile(join(images, filename))
      entries.push({ idiom: 'universal', ...appearance(variant), filename, scale: `${scale}x` })
    }
  }
  writeJson(join(images, 'Contents.json'), { images: entries, info })

  const colors = join(assets, 'LaunchBackground.colorset')
  mkdirSync(colors, { recursive: true })
  writeJson(join(colors, 'Contents.json'), {
    colors: Object.entries(VARIANTS).map(([variant, { background }]) => {
      const [red, green, blue] = [1, 3, 5].map((at) => `0x${background.slice(at, at + 2).toUpperCase()}`)
      return {
        idiom: 'universal',
        ...appearance(variant),
        color: { 'color-space': 'srgb', components: { red, green, blue, alpha: '1.000' } },
      }
    }),
    info,
  })
}

async function writeAndroid() {
  const res = join(root, 'android/app/src/main/res')
  const size = ANDROID_ICON * ANDROID_SCALE
  for (const [variant, folder] of [['light', 'drawable-xxxhdpi'], ['dark', 'drawable-night-xxxhdpi']]) {
    mkdirSync(join(res, folder), { recursive: true })
    const mark = await wordmark(variant, ANDROID_MARK_WIDTH * ANDROID_SCALE).toBuffer()
    // Transparent: the colour is splash_background, in values and values-night.
    await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: mark, gravity: 'centre' }])
      .png()
      .toFile(join(res, folder, 'splash_icon.png'))
  }
}

await writeIos()
await writeAndroid()
console.log('Decanti launch assets written (light and dark).')
