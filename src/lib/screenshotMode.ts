import { MOBILE_APP_SCHEME } from './mobileDeepLinks'

/**
 * Screenshot mode, for the "iOS simulator screenshots" workflow in
 * codemagic.yaml only. That build sets VITE_SCREENSHOT_MODE=1 and leaves out
 * the Supabase keys, so the app runs on the phone alone with a sample cellar,
 * and a deep link such as com.northline.decanti://screenshot/recap opens a
 * screen to capture. Release builds never set the flag, so none of it runs.
 */
export const SCREENSHOT_MODE = import.meta.env.VITE_SCREENSHOT_MODE === '1'

export const SCREENSHOT_EVENT = 'decanti:screenshot'

// `ocr` and `ocr-plain` open the on-device OCR check (src/lib/ocrCheck.ts).
export const SCREENSHOT_SCREENS = ['cellar', 'add', 'recap', 'toasts', 'ocr', 'ocr-plain'] as const
export type ScreenshotScreen = (typeof SCREENSHOT_SCREENS)[number]

const PREFIX = `${MOBILE_APP_SCHEME}://screenshot/`

export function parseScreenshotLink(url: string): ScreenshotScreen | null {
  if (!url.startsWith(PREFIX)) return null
  const name = url.slice(PREFIX.length).split(/[/?#]/)[0]
  return (SCREENSHOT_SCREENS as readonly string[]).includes(name ?? '') ? (name as ScreenshotScreen) : null
}
