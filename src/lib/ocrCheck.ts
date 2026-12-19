/**
 * The on-device OCR self-check, for screenshot builds only (issue #336). The
 * `ocr` screen (VITE_SCREENSHOT_START=ocr at launch, or the screenshot/ocr
 * deep link) reads a sample label bundled with that build (src/screenshot/)
 * with the SIMD core and then the plain core, and shows both results, so the
 * iOS simulator and Android emulator workflows can prove the bundled engine
 * loads inside the native app. `ocr-plain` runs the plain core only. Each run
 * logs one line a script can grep:
 * `DECANTI_OCR_CHECK PASS core=simd ms=1840 text=RIVERSTONE ...`.
 */

export type OcrCore = 'simd' | 'plain'

/** The cores each OCR screen runs, in order; null for the other screens. */
export function ocrCoresFor(screen: string): OcrCore[] | null {
  if (screen === 'ocr') return ['simd', 'plain']
  if (screen === 'ocr-plain') return ['plain']
  return null
}

/** Words printed on src/screenshot/ocr-sample-label.jpg; all must be read. */
export const OCR_CHECK_WORDS = ['RIVERSTONE', 'ESTATE', 'CABERNET', 'SAUVIGNON', 'NAPA', 'VALLEY', '2019'] as const

export const OCR_CHECK_TAG = 'DECANTI_OCR_CHECK'

export type OcrCheckResult = {
  pass: boolean
  core: OcrCore
  ms: number
  /** The text read, whitespace collapsed. Empty when the engine failed. */
  text: string
  missing: string[]
  error?: string
}

export function collapseText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The expected words that the OCR text doesn't contain (case-insensitive). */
export function missingWords(text: string): string[] {
  const upper = text.toUpperCase()
  return OCR_CHECK_WORDS.filter((word) => !upper.includes(word))
}

export function evaluateOcrCheck(text: string, core: OcrCore, ms: number): OcrCheckResult {
  const missing = missingWords(text)
  return { pass: missing.length === 0, core, ms: Math.round(ms), text: collapseText(text), missing }
}

export function failedOcrCheck(error: unknown, core: OcrCore, ms: number): OcrCheckResult {
  const message = error instanceof Error ? error.message : String(error)
  return { pass: false, core, ms: Math.round(ms), text: '', missing: [...OCR_CHECK_WORDS], error: collapseText(message) || 'unknown error' }
}

/** One console line; `text=` or `error=` comes last so it may contain spaces. */
export function formatOcrCheckLine(result: OcrCheckResult): string {
  const head = `${OCR_CHECK_TAG} ${result.pass ? 'PASS' : 'FAIL'} core=${result.core} ms=${result.ms}`
  if (result.error) return `${head} error=${result.error.slice(0, 300)}`
  const missing = result.missing.length ? ` missing=${result.missing.join(',')}` : ''
  return `${head}${missing} text=${result.text.slice(0, 300)}`
}
