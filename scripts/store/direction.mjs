/**
 * How the finished store images look (#514): direction B, "Terracotta Label",
 * picked by Matt on 2026-12-23. A solid band of the White theme's accent with the
 * caption, and the app below it at its own size, from edge to edge, running off
 * the bottom. Only numbers and choices here; compose.mjs draws and checks them.
 */
import { readFileSync } from 'node:fs'

export const NAME = 'B, Terracotta Label'

/** Reads a colour from the White theme in src/index.css, so the images follow the app. */
function whiteToken(name) {
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8')
  const theme = css.slice(css.indexOf("[data-theme='light'] {"))
  return theme.slice(0, theme.indexOf('}')).match(new RegExp(`${name}: ([^;]+);`))[1]
}
export const COLOURS = { band: whiteToken('--accent'), caption: whiteToken('--on-accent'), page: whiteToken('--bg'), tint: whiteToken('--accent-soft') }

/** White screens, and the last one Red, so the set shows both themes. */
export const themeOf = (shot) => (shot === '05-passport' ? 'red' : 'white')

/** Every caption breaks where it reads best, not where it happens to run out of room. */
export const LINES = {
  '01-menu-scan': ['Scan a wine list.', 'See what matches your taste.'],
  '02-cellar': ['Rate your wines and', 'see them ranked.'],
  '03-friends': ['See the bottles your', 'friends share.'],
  '04-wine': ['Keep the price, place', 'and tasting notes.'],
  '05-passport': ['Your wine passport,', 'stamped as you taste.'],
}
/** The line under a caption that says what needs Pro, as shares of the caption's size. `drop` moves both down, clear of the top edge. */
export const NOTE = { size: 0.52, weight: 600, gap: 0.2, drop: 0.3 }
export const TYPE = { weight: 800, lineHeight: 1.18, letterSpacing: '-0.02em' }

/**
 * In the file's pixels. `band` is the label's height and `left` where its text
 * starts. `skip` is how much of the empty top of the app's header is left out.
 * The three are at or a few pixels off the art director's mock-up (460, 420 and 340)
 * so that on every shot the bottom edge falls between two lines, never through one.
 */
export const LAYOUT = {
  'ios-6.9': { band: 460, left: 66, size: 85, skip: 0 },
  'ios-6.3': { band: 412, left: 60, size: 78, skip: 6 },
  play: { band: 322, left: 54, size: 70, skip: 8 },
}

/**
 * A `skip` for one picture only. The passport on the 6.9" size, with its top kept
 * whole, ends between the first row of journeys and their names; this much less
 * of the header's empty top brings the names in (18 is the most: at 19 the top edge
 * cuts the Back button). The 6.3" scan, with the usual
 * 6px left out, ends just under a divider, which draws a line along the edge.
 */
export const SKIP = { 'ios-6.9/05-passport': 18, 'ios-6.3/01-menu-scan': 0 }

/** A taller label for one picture only: the scan has a note under its caption, and ends above the second card's reasons. */
export const BAND = { 'play/01-menu-scan': 368 }

/** The Play feature graphic: the wordmark on a pale tint, the first caption on the label. */
export const FEATURE = {
  id: 'feature-graphic',
  width: 1024,
  height: 500,
  split: 500,
  lines: ['Scan a wine list.', 'See what matches', 'your taste.'],
  wordmark: { file: 'public/brand/wordmark-light.png', left: 55, width: 390 },
  left: 548,
  size: 48,
  alt: 'The Decanti wordmark, with a wine glass for its letter c, beside the words "Scan a wine list. See what matches your taste."',
}
