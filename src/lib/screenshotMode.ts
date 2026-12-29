import { MOBILE_APP_SCHEME } from './mobileDeepLinks'

/**
 * Screenshot mode, for the "iOS simulator screenshots" workflow in
 * codemagic.yaml only. That build sets VITE_SCREENSHOT_MODE=1 and leaves out
 * the Supabase keys, so the app runs on the phone alone, with a sample cellar
 * unless the start screen is `first-run`,
 * or with an account on a stand-in server (src/lib/testServer.ts),
 * and a deep link such as com.northline.decanti://screenshot/recap opens a
 * screen to capture. Release builds never set the flag, so none of it runs.
 */
export const SCREENSHOT_MODE = import.meta.env.VITE_SCREENSHOT_MODE === '1'

export const SCREENSHOT_EVENT = 'decanti:screenshot'

// `ocr` opens the on-device OCR check (src/lib/ocrCheck.ts) and runs the SIMD
// core, then the plain one; `ocr-plain` runs the plain core only.
// `first-run` opens the app with nothing seeded or answered (src/screenshot/startCellar.ts).
// `welcome` is the same in a build with a stand-in server, where a new person first meets the welcome screen.
// `welcome-offline` is `welcome` for a flow that has the app believe the phone lost its connection (src/screenshot/standInPhone.ts).
// `menu` to `quiz` show real screens with sample data (src/screenshot/sampleScreens.ts).
export const SCREENSHOT_SCREENS = ['cellar', 'add', 'recap', 'toasts', 'menu', 'menu-save', 'pro', 'share', 'after-save', 'rank', 'wine', 'ranking', 'shop', 'badge-tiers', 'quiz', 'first-run', 'welcome', 'welcome-offline', 'ocr', 'ocr-plain'] as const
export type ScreenshotScreen = (typeof SCREENSHOT_SCREENS)[number]

/** Carries the sample menu to MenuScan, which shows it as scan results. */
export const SCREENSHOT_MENU_EVENT = 'decanti:screenshot-menu'

export function asScreenshotScreen(name: string | null | undefined): ScreenshotScreen | null {
  const trimmed = (name ?? '').trim()
  return (SCREENSHOT_SCREENS as readonly string[]).includes(trimmed) ? (trimmed as ScreenshotScreen) : null
}

/**
 * The screen to open at launch, with no deep link: the iOS simulator asks
 * "Open in Decanti?" before it passes a custom-scheme link on, so the
 * simulator workflow can't rely on links. VITE_SCREENSHOT_START bakes one in
 * at build time (`ocr` for an OCR-only run); in the native app a
 * Documents/screenshot-start.txt that the script writes before each launch
 * wins over it (see readStartScreen in src/lib/screenshotEvidence.ts).
 */
export const SCREENSHOT_START = SCREENSHOT_MODE ? asScreenshotScreen(import.meta.env.VITE_SCREENSHOT_START) : null

/** Logged when a screen has opened, so scripts can tell it really did. */
export const SCREENSHOT_OPENED_TAG = 'DECANTI_SCREEN opened='

const PREFIX = `${MOBILE_APP_SCHEME}://screenshot/`

export function parseScreenshotLink(url: string): ScreenshotScreen | null {
  if (!url.startsWith(PREFIX)) return null
  return asScreenshotScreen(url.slice(PREFIX.length).split(/[/?#]/)[0])
}
