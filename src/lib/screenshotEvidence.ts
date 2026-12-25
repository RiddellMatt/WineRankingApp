import { isNativeApp } from './platform'
import { asScreenshotScreen, SCREENSHOT_START, type ScreenshotScreen } from './screenshotMode'

/**
 * Screenshot builds only. The simulator and emulator scripts need proof that
 * a screen opened and what the OCR check found, not just a screenshot. Each
 * line goes to the console (Capacitor copies it to the app's stdout in Debug
 * builds) and, in the native app, to Documents/screenshot-log.txt, which the
 * iOS script reads from the app's data container in case stdout is lost.
 */
export const EVIDENCE_FILE = 'screenshot-log.txt'
export const START_FILE = 'screenshot-start.txt'

let writes: Promise<void> = Promise.resolve()

export function logEvidence(line: string): Promise<void> {
  console.log(line)
  if (!isNativeApp()) return Promise.resolve()
  writes = writes.then(async () => {
    try {
      const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
      const file = { path: EVIDENCE_FILE, directory: Directory.Documents, encoding: Encoding.UTF8, data: `${line}\n` }
      try {
        await Filesystem.appendFile(file)
      } catch {
        await Filesystem.writeFile(file)
      }
    } catch (err) {
      console.warn('screenshot evidence: could not write the log file', err)
    }
  })
  return writes
}

/**
 * The root font size the app is really drawn at, for runs that change the
 * phone's text size (SIM_TEXT_SIZES). 16 is the default size, 24 the largest
 * the app grows to (src/lib/dynamicType.ts).
 */
export function logTextSize(): Promise<void> {
  return logEvidence(`DECANTI_TEXT root=${parseFloat(getComputedStyle(document.documentElement).fontSize)}`)
}

/** The launch screen: Documents/screenshot-start.txt in the native app, else VITE_SCREENSHOT_START. */
export async function readStartScreen(): Promise<ScreenshotScreen | null> {
  if (isNativeApp()) {
    try {
      const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
      const { data } = await Filesystem.readFile({ path: START_FILE, directory: Directory.Documents, encoding: Encoding.UTF8 })
      const screen = asScreenshotScreen(typeof data === 'string' ? data : null)
      if (screen) return screen
    } catch {
      // No file: the script didn't ask for a screen.
    }
  }
  return SCREENSHOT_START
}
