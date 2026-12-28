/**
 * The raw captures on disk: how they are checked and read back. This is the seam
 * for the composed set (#514): a compose step calls `readCaptures(folder)` and
 * needs neither the app nor Playwright. Guide: docs/store/SCREENSHOTS.md.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SETS, SHOTS, THEMES } from './shots.mjs'

/**
 * The lowest row (not included), in the file's pixels, a box's bottom border can
 * be painted on, from its bottom in CSS px. Chromium paints an edge on a whole
 * pixel, which can be below the box's own fractional edge, and a box moved by a
 * transform smears one file pixel further.
 */
export const paintedBottom = (bottom, pixelRatio) => Math.ceil(Math.max(bottom, Math.round(bottom)) * pixelRatio - 0.01) + 1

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

const headCommit = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(new URL('.', import.meta.url)) }).toString().trim()

/** Why this list isn't today's whole set: each size, theme and shot once, as `SETS` has it, from a clean `commit`. */
function setProblems({ commit: from, clean, captures }, commit, requireClean) {
  const problems = []
  if (from !== commit) problems.push(`was captured at commit ${String(from).slice(0, 12)}, not this one (${commit.slice(0, 12)})`)
  if (requireClean && clean !== true) problems.push('was captured with uncommitted changes (clean is not true)')
  const listed = new Map()
  for (const capture of captures) {
    const key = `${capture.set}/${capture.theme}/${capture.shot}`
    listed.set(key, [...(listed.get(key) ?? []), capture])
  }
  for (const set of SETS) for (const theme of THEMES) for (const shot of SHOTS) {
    const key = `${set.id}/${theme}/${shot.id}`
    const found = listed.get(key) ?? []
    listed.delete(key)
    if (found.length !== 1) problems.push(found.length ? `lists ${key} ${found.length} times` : `is missing ${key}`)
    else if (found[0].file !== `${key}.png` || found[0].width !== set.width || found[0].height !== set.height || found[0].pixelRatio !== set.pixelRatio) {
      problems.push(`has the wrong file or size for ${key}`)
    }
  }
  problems.push(...[...listed.keys()].map((key) => `lists ${key}, which isn't in the set`))
  return problems
}

/**
 * Every raw capture in a folder that `npm run store:screenshots` wrote, checked
 * against captures.json: `{ commit, clean, captures: [{ set, theme, shot, file,
 * path, width, height, pixelRatio, tabBarSpace, claim, pro, parts, floor, sheet, sha256 }] }`. Boxes
 * are `{ x, y, width, height }` in the file's pixels. Throws if the set isn't
 * whole, is from another commit or uncommitted changes, or a file is missing,
 * changed or the wrong kind.
 */
export function readCaptures(folder, { commit = headCommit(), requireClean = true } = {}) {
  const index = JSON.parse(readFileSync(join(folder, 'captures.json'), 'utf8'))
  const wrong = setProblems(index, commit, requireClean)
  if (wrong.length) throw new Error(`${folder} can't be used: ${wrong.slice(0, 5).join('; ')}${wrong.length > 5 ? `; and ${wrong.length - 5} more` : ''}. Run npm run store:screenshots on a clean checkout.`)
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
