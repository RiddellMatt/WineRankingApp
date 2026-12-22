/**
 * What the native launch screens show, read from the files that ship: the iOS
 * storyboard and asset catalog, and Android's splash resources. Used by
 * launch-screen.test.ts and harness/launch.mjs.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const ASSETS = join(ROOT, 'ios/App/App/Assets.xcassets')
const RES = join(ROOT, 'android/app/src/main/res')
const read = (path) => readFileSync(path, 'utf8')

function one(text, pattern, what) {
  const match = text.match(pattern)
  if (!match) throw new Error(`Launch screen: ${what} not found`)
  return match[1]
}

const forVariant = (entries, variant) =>
  entries.filter((entry) => {
    const dark = entry.appearances?.some((a) => a.appearance === 'luminosity' && a.value === 'dark') ?? false
    return dark === (variant === 'dark')
  })

/** `variant`: 'light' or 'dark'. */
export function iosLaunch(variant) {
  const board = read(join(ROOT, 'ios/App/App/Base.lproj/LaunchScreen.storyboard'))
  const image = one(board, /<imageView [^>]*image="([^"]+)"/, 'the wordmark')
  const root = one(board, /<view key="view"[^>]* id="([^"]+)"/, 'the root view')
  const mark = one(board, /<imageView [^>]* id="([^"]+)"/, 'the wordmark id')
  const color = one(board, /<color key="backgroundColor" name="([^"]+)"/, 'the named background colour')
  for (const axis of ['centerX', 'centerY']) {
    if (!board.includes(`firstItem="${mark}" firstAttribute="${axis}" secondItem="${root}" secondAttribute="${axis}"`)) {
      throw new Error(`Launch screen: the wordmark is not centred (${axis})`)
    }
  }
  const colors = JSON.parse(read(join(ASSETS, `${color}.colorset/Contents.json`))).colors
  const images = JSON.parse(read(join(ASSETS, `${image}.imageset/Contents.json`))).images
  const [background] = forVariant(colors, variant).map(({ color: { components: c } }) =>
    `#${[c.red, c.green, c.blue].map((part) => part.replace('0x', '')).join('')}`.toLowerCase())
  return {
    background,
    images: forVariant(images, variant).map(({ filename }) => join(ASSETS, `${image}.imageset`, filename)),
    widthShare: Number(one(board, /firstAttribute="width" secondItem="[^"]+" secondAttribute="width" multiplier="([\d.]+)"/, 'the width')),
    maxWidth: Number(one(board, /firstAttribute="width" relation="lessThanOrEqual" constant="(\d+)"/, 'the widest size')),
  }
}

/** The splash icon is drawn on a 288dp square, of which Android shows a 192dp circle. */
export function androidLaunch(variant) {
  const night = variant === 'dark' ? '-night' : ''
  const icon = join(RES, `drawable${night}-xxxhdpi/splash_icon.png`)
  if (!existsSync(icon)) throw new Error(`Launch screen: no ${variant} splash_icon`)
  return {
    background: one(read(join(RES, `values${night}/splash.xml`)), /name="splash_background">(#\w{6})</, 'splash_background').toLowerCase(),
    icon,
    square: 288,
    circle: 192,
  }
}
