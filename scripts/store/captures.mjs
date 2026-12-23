/**
 * The raw captures on disk: how they are checked and read back. This is the seam
 * for the composed set (#514): a compose step calls `readCaptures(folder)` and
 * needs neither the app nor Playwright. Guide: docs/store/SCREENSHOTS.md.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SETS, SHOTS, THEMES } from './shots.mjs'

/** Google Play's limit for one screenshot; Apple gives none. */
const MAX_BYTES = 8 * 1024 * 1024
export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

/** What a PNG's own bytes say about it. Throws on anything that isn't a PNG. */
export function pngInfo(buffer) {
  if (buffer.toString('latin1', 0, 8) !== '\x89PNG\r\n\x1a\n') throw new Error('not a PNG')
  const info = { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bitDepth: buffer[24], colorType: buffer[25], transparency: false }
  for (let at = 8; at < buffer.length; at += 12 + buffer.readUInt32BE(at)) {
    if (buffer.toString('latin1', at + 4, at + 8) === 'tRNS') info.transparency = true
  }
  return info
}

/** Why the stores would refuse this file, or nothing. Colour type 2 is RGB without alpha. */
export function pngProblems(buffer, { width, height }) {
  const png = pngInfo(buffer)
  const problems = []
  if (png.width !== width || png.height !== height) problems.push(`is ${png.width}x${png.height}, not ${width}x${height}`)
  if (png.bitDepth !== 8 || png.colorType !== 2 || png.transparency) problems.push(`isn't 8-bit RGB without alpha (depth ${png.bitDepth}, colour type ${png.colorType}${png.transparency ? ', tRNS' : ''})`)
  if (buffer.length > MAX_BYTES) problems.push(`is ${(buffer.length / 1024 / 1024).toFixed(1)} MB, over 8`)
  return problems
}

/**
 * Every raw capture in a folder that `npm run store:screenshots` wrote, checked
 * against captures.json: `{ commit, clean, captures: [{ set, theme, shot, file,
 * path, width, height, pixelRatio, tabBarSpace, claim, pro, sha256 }] }`. Boxes
 * are `{ x, y, width, height }` in the file's pixels. Throws if a file is
 * missing, changed or the wrong kind.
 */
export function readCaptures(folder) {
  const index = JSON.parse(readFileSync(join(folder, 'captures.json'), 'utf8'))
  const wanted = SETS.length * THEMES.length * SHOTS.length
  if (index.captures.length !== wanted) throw new Error(`${folder} lists ${index.captures.length} captures, not ${wanted}`)
  return {
    ...index,
    captures: index.captures.map((capture) => {
      const path = join(folder, capture.file)
      const png = readFileSync(path)
      const problems = pngProblems(png, capture)
      if (sha256(png) !== capture.sha256) problems.push('was changed after the capture')
      if (problems.length) throw new Error(`${capture.file} ${problems.join('; ')}`)
      return { ...capture, path }
    }),
  }
}
