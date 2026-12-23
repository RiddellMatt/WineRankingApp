import { createHash } from 'node:crypto'

/**
 * Recognises copies of Apple's download without holding any of it
 * (sign-in-buttons.test.ts). Hashes only: nothing here can be turned back into
 * the artwork.
 */
export interface AppleTraces {
  /** SHA-256 of the download and of every file in it. */
  files: Record<string, string>
  /** SHA-256 of each text file in it with all whitespace removed. */
  unspaced: string[]
  /** SHA-256 of runs of `window` numbers from the logo's drawn path. */
  window: number
  path: string[]
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

export const unspacedHash = (data: Buffer) => sha256(data.toString('latin1').replace(/\s+/g, ''))

/** The numbers in a text, written one way, so spacing, commas and line breaks don't count. */
const numbersIn = (text: string) => (text.match(/-?(?:\d+(?:\.\d+)?|\.\d+)/g) ?? []).map(Number)

/** Fingerprints of one path's `d`: windows end to end, and one flush with its end. */
export function pathFingerprints(d: string, window: number): string[] {
  const numbers = numbersIn(d)
  const starts = new Set<number>()
  for (let at = 0; at + window <= numbers.length; at += window) starts.add(at)
  if (numbers.length >= window) starts.add(numbers.length - window)
  return [...starts].map((at) => sha256(numbers.slice(at, at + window).join(' ')))
}

const urlDecoded = (text: string) => text.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

/** Base64, on one line or wrapped. */
const BASE64 = /(?:[A-Za-z0-9+/]{16,}={0,2}[ \t]*\r?\n[ \t]*)*[A-Za-z0-9+/]{2,}={0,2}/g

/** How `file` carries something of Apple's, or null if nothing shows. */
export function appleTrace(file: Buffer, traces: AppleTraces): string | null {
  const exact = new Set(Object.values(traces.files))
  const unspaced = new Set(traces.unspaced)
  const path = new Set(traces.path)

  function inBytes(data: Buffer, text = data.toString('latin1')): string | null {
    if (exact.has(sha256(data))) return 'a file from the download'
    if (unspaced.has(unspacedHash(data))) return 'a file from the download, respaced'
    const numbers = numbersIn(text)
    for (let at = 0; at + traces.window <= numbers.length; at++) {
      if (path.has(sha256(numbers.slice(at, at + traces.window).join(' ')))) return "the logo's path data"
    }
    return null
  }

  const raw = file.toString('latin1')
  const decoded = urlDecoded(raw)
  const texts = decoded === raw ? [raw] : [raw, decoded]
  for (const text of texts) {
    const found = inBytes(Buffer.from(text, 'latin1'), text)
    if (found) return found
    // Line breaks and slashes written as escapes, as in a JSON string.
    for (const [run] of text.replace(/\\[rn]/g, '\n').replace(/\\\//g, '/').matchAll(BASE64)) {
      if (run.length < 40) continue
      const inside = inBytes(Buffer.from(run.replace(/\s+/g, ''), 'base64'))
      if (inside) return `${inside}, as base64`
    }
  }
  return null
}
