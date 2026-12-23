import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

interface AppleLogo {
  url: string
  sha256: string
  /** Git-ignored: the files are Apple's, and this repo is public. */
  dir: string
  files: Record<string, { from: string; bytes: number; sha256: string }>
}

export const APPLE_LOGO: AppleLogo = JSON.parse(readFileSync(join(ROOT, 'scripts/apple-sign-in-logo.json'), 'utf8'))
export const APPLE_LOGO_DIR = join(ROOT, APPLE_LOGO.dir)
export const FETCH_APPLE_LOGO = 'node scripts/fetch-apple-sign-in-logo.mjs'

/** The logo files that aren't there, or aren't exactly Apple's. */
export function missingAppleLogo(dir = APPLE_LOGO_DIR): string[] {
  return Object.entries(APPLE_LOGO.files).filter(([name, { sha256 }]) => {
    try {
      return createHash('sha256').update(readFileSync(join(dir, name))).digest('hex') !== sha256
    } catch {
      return true
    }
  }).map(([name]) => name)
}
