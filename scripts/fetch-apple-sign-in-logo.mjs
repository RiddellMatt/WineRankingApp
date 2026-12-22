#!/usr/bin/env node
/**
 * Downloads Apple's Sign in with Apple logo into a git-ignored folder, for the
 * app build to bundle (#482). This repo is public and Apple's licence bars
 * passing the files on, so they are never committed.
 *
 *   node scripts/fetch-apple-sign-in-logo.mjs               download from Apple
 *   node scripts/fetch-apple-sign-in-logo.mjs --from x.dmg  use a downloaded copy
 *
 * What it takes, and the hashes it must match: scripts/apple-sign-in-logo.json.
 * Works on macOS and Linux with nothing but Node and curl: the disk image is
 * unpacked here, so there is no hdiutil or 7-Zip to install.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const { url, sha256, dir, files } = JSON.parse(readFileSync(join(root, 'scripts/apple-sign-in-logo.json'), 'utf8'))
const out = join(root, dir)
const hash = (data) => createHash('sha256').update(data).digest('hex')

function fail(message) {
  console.error(`\n[apple logo] ${message}\n`)
  process.exit(1)
}

function alreadyHere() {
  try {
    return Object.entries(files).every(([name, file]) => hash(readFileSync(join(out, name))) === file.sha256)
  } catch {
    return false
  }
}

function download() {
  const folder = mkdtempSync(join(tmpdir(), 'apple-logo-'))
  // Listened for, so Ctrl-C stops curl and this goes on to clean up rather than dying on the spot.
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const ignore = () => {}
  for (const signal of signals) process.on(signal, ignore)
  let failure
  try {
    const path = join(folder, 'logo.dmg')
    execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', '--proto', '=https', '--retry', '3', '--max-time', '60', '--output', path, url], { stdio: ['ignore', 'ignore', 'inherit'] })
    return readFileSync(path)
  } catch (error) {
    failure = error.code === 'ENOENT' && error.path === 'curl'
      ? 'curl is needed for the download, and it is not installed.'
      : `Could not download ${url} (${error.message.split('\n')[0]}). If it says 404, Apple has moved it: look on https://developer.apple.com/design/resources/.`
  } finally {
    rmSync(folder, { recursive: true, force: true })
    for (const signal of signals) process.off(signal, ignore)
  }
  // Not from inside the try: exiting there would skip the clean-up.
  fail(failure)
}

/** The disk inside a zlib-compressed .dmg, which is a list of compressed blocks and a map of where each goes. */
function unpack(dmg) {
  const trailer = dmg.subarray(-512)
  const mapAt = Number(trailer.readBigUInt64BE(0xd8))
  const map = dmg.toString('utf8', mapAt, mapAt + Number(trailer.readBigUInt64BE(0xe0)))
  const blocks = map.slice(map.indexOf('<key>blkx</key>')).split('</array>')[0]
  const pieces = []
  for (const [, base64] of blocks.matchAll(/<data>([^<]*)<\/data>/g)) {
    const table = Buffer.from(base64, 'base64')
    const firstSector = Number(table.readBigUInt64BE(8))
    for (let i = 0; i < table.readUInt32BE(200); i++) {
      const entry = 204 + i * 40
      if (table.readUInt32BE(entry) !== 0x80000005) continue // Empty space, or the end marker.
      const from = Number(table.readBigUInt64BE(entry + 24))
      const data = inflateSync(dmg.subarray(from, from + Number(table.readBigUInt64BE(entry + 32))))
      pieces.push([(firstSector + Number(table.readBigUInt64BE(entry + 8))) * 512, data])
    }
  }
  const disk = Buffer.alloc(Math.max(0, ...pieces.map(([at, data]) => at + data.length)))
  for (const [at, data] of pieces) data.copy(disk, at)
  return disk
}

/** The file with this size and hash. A small file sits in one piece, at the start of a sector. */
function find(disk, { bytes, sha256: wanted }) {
  for (let at = 0; at + bytes <= disk.length; at += 512) {
    if (disk.toString('latin1', at, at + 5) !== '<?xml') continue
    const data = disk.subarray(at, at + bytes)
    if (hash(data) === wanted) return data
  }
  return null
}

const [flag, from] = process.argv.slice(2)
if (flag !== undefined && (flag !== '--from' || !from)) fail('Usage: node scripts/fetch-apple-sign-in-logo.mjs [--from <file.dmg>]')

if (!flag && alreadyHere()) {
  console.log(`[apple logo] Already in ${dir}/.`)
  process.exit(0)
}

console.log("[apple logo] Apple's artwork, used under its \"Developer Artwork License Agreement for Sign in with Apple\" (EA1677), which Matt accepted for the company on 2026-12-22. For building Decanti only: don't commit it or pass it on.")
const dmg = flag ? readFileSync(from) : download()
if (dmg.length < 512 || dmg.toString('latin1', dmg.length - 512, dmg.length - 508) !== 'koly') fail(`Expected a disk image and got something else (${dmg.length} bytes). Nothing was saved.`)
if (hash(dmg) !== sha256) {
  fail(`Apple's download has changed, so nothing was saved.\n  expected sha256 ${sha256}\n  got      sha256 ${hash(dmg)}\nDon't just update the hash. Open the new file, check its licence is still the one Matt accepted and look at the logos, then update scripts/apple-sign-in-logo.json.`)
}

const disk = unpack(dmg)
const found = Object.entries(files).map(([name, file]) => [name, file, find(disk, file)])
const missing = found.filter(([, , data]) => !data)
if (missing.length) fail(`Not in the download: ${missing.map(([, file]) => file.from).join(', ')}. Nothing was saved.`)

mkdirSync(out, { recursive: true })
for (const [name, , data] of found) {
  writeFileSync(join(out, `${name}.part`), data)
  renameSync(join(out, `${name}.part`), join(out, name))
}
console.log(`[apple logo] Saved ${found.map(([name]) => name).join(' and ')}, unmodified, in ${dir}/ (git-ignored).`)
