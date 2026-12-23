import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { APPLE_LOGO, APPLE_LOGO_DIR, FETCH_APPLE_LOGO, missingAppleLogo } from './apple-sign-in-logo.ts'
import { appleTrace, pathFingerprints, unspacedHash, type AppleTraces } from './apple-logo-traces.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url))
const css = read('src/index.css').toString()

test('provider buttons take no theme colours, in any state (#482)', () => {
  const rules = [...css.matchAll(/([^{}]*\.btn\.oauth\.(?:apple|google|provider)[^{}]*)\{([^}]*)\}/g)]
  assert.ok(rules.length >= 4)
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /(?:background|color|border)[\w-]*:[^;]*var\(/, selector.trim())
  }
})

test("Google's G is the bundle's own artwork, untouched (#482)", () => {
  // Changing the file on purpose? Take it from Google's bundle (src/assets/sign-in/README.md), then update this.
  assert.equal(createHash('sha256').update(read('src/assets/sign-in/google-g.png')).digest('hex'), '9cde0975c3c98fee7797580f71a40894d7be327de95b9db43ebff9a623a25e30')
})

test('Google Sans ships in the app with its licence, and only the Google button uses it (#482)', () => {
  assert.match(read('src/main.tsx').toString(), /@fontsource\/google-sans\/latin-500\.css/)
  assert.ok(existsSync(new URL('../public/fonts/GoogleSans-OFL.txt', import.meta.url)))
  assert.equal(css.match(/'Google Sans'/g)?.length, 1)
  assert.match(css, /\.btn\.oauth\.google:hover \{[^}]*font-family: 'Google Sans'/)
})

const root = new URL('..', import.meta.url).pathname
const hasLogo = missingAppleLogo().length === 0
/** For the tests that need Apple's files. One loud line, not one per test. */
const skip = hasLogo ? false : "Apple's logo isn't here"
if (!hasLogo) console.warn(`\n*** Apple's sign-in logo is not here, so the tests that need it are skipped. Run: ${FETCH_APPLE_LOGO} ***\n`)

function build(args: string[]) {
  return spawnSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--emptyOutDir', '--logLevel', 'error', ...args], { cwd: root, encoding: 'utf8' })
}

/** Every built file, joined. */
const contents = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => readFileSync(join(entry.parentPath, entry.name), 'latin1'))

const traces: AppleTraces = JSON.parse(read('scripts/apple-sign-in-logo.traces.json').toString())
/** A file saved other ways: what a paste, an editor or a tool might leave behind. */
const disguises = (file: Buffer): Record<string, Buffer> => {
  const base64 = file.toString('base64')
  const wrapped = base64.replace(/.{76}/g, '$&\n')
  return Object.fromEntries(Object.entries({
    'as it is': file.toString('latin1'),
    'as base64': `const logo = "${base64}"`,
    'as wrapped base64': `logo:\n  ${wrapped.replace(/\n/g, '\r\n  ')}\n`,
    'as wrapped base64 in JSON': JSON.stringify({ logo: wrapped }),
    'URL-encoded': `url("data:image/svg+xml,${encodeURIComponent(file.toString('latin1'))}")`,
    'as URL-encoded base64': encodeURIComponent(base64),
  }).map(([name, text]) => [name, Buffer.from(text, 'latin1')]))
}

/*
 * What this catches, in any tracked file: a file from Apple's download (any
 * format) as it is, or as one base64 or URL-encoded block; a text one with its
 * spacing changed; and the logo's drawn path, however it is spaced or wrapped.
 * What it cannot catch, and a person has to: a re-drawn or tidied path (rounded
 * or converted numbers), a PNG export, screenshot or other rasterised copy, a
 * compressed or otherwise encoded one (gzip, hex, a PDF of your own, a binary
 * file pasted inside a larger one), and a file committed and later deleted,
 * which stays in the history.
 */
test("nothing of Apple's is tracked in this public repo (#482)", () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split(/[\0\n]/).filter(Boolean)
  const names = Object.keys(APPLE_LOGO.files).map((name) => `${APPLE_LOGO.dir}/${name}`)
  assert.deepEqual(git('ls-files', '-z', APPLE_LOGO.dir), [])
  assert.deepEqual(git('check-ignore', ...names), names)
  // The recorded hashes are of this download.
  assert.equal(traces.files['Logo-Sign-in-with-Apple.dmg'], APPLE_LOGO.sha256)
  for (const file of Object.values(APPLE_LOGO.files)) assert.equal(traces.files[file.from], file.sha256, file.from)
  for (const path of git('ls-files', '-z').filter((file) => existsSync(join(root, file)))) {
    assert.equal(appleTrace(read(path), traces), null, path)
  }
})

test('a copy is recognised however it is spaced, wrapped or encoded (#482)', () => {
  // A made-up drawing, so this needs none of Apple's.
  const d = `M${Array.from({ length: 40 }, (_, i) => `${i}.5,${i * 7}.25`).join(' C')}z`
  const svg = Buffer.from(`<?xml version="1.0"?>\n<svg>\n  <path d="${d}"/>\n</svg>\n`)
  const made: AppleTraces = {
    files: { 'logo.svg': createHash('sha256').update(svg).digest('hex') },
    unspaced: [unspacedHash(svg)],
    window: 16,
    path: pathFingerprints(d, 16),
  }
  const pathOnly = { ...made, files: {}, unspaced: [] }
  for (const [name, file] of Object.entries(disguises(svg))) {
    assert.ok(appleTrace(file, made), name)
    assert.ok(appleTrace(file, pathOnly), `path alone, ${name}`)
  }
  assert.ok(appleTrace(Buffer.from(svg.toString().replace(/>/g, '>\n\n')), { ...made, path: [] }), 'respaced')
  assert.ok(appleTrace(Buffer.from(`export const shape =\n  '${d.replace(/ /g, '\n').replace(/,/g, ' ')}'`), made), 'the path, rewrapped')
  assert.equal(appleTrace(Buffer.from(svg.toString().replace(/\.5/g, '.4')), made), null)
  assert.equal(appleTrace(Buffer.from('<svg><path d="M0 0h24v24z"/></svg>'), made), null)
})

test("the recorded fingerprints recognise Apple's own files (#482)", { skip }, () => {
  for (const name of Object.keys(APPLE_LOGO.files)) {
    const logo = readFileSync(join(APPLE_LOGO_DIR, name))
    for (const [how, file] of Object.entries(disguises(logo))) {
      assert.ok(appleTrace(file, traces), `${name} ${how}`)
      assert.ok(appleTrace(file, { ...traces, files: {}, unspaced: [] }), `${name} path, ${how}`)
    }
  }
})

test('a logo that is absent or altered counts as missing (#482)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-logo-'))
  try {
    const names = Object.keys(APPLE_LOGO.files)
    assert.deepEqual(missingAppleLogo(dir), names)
    for (const name of names) writeFileSync(join(dir, name), '<svg/>')
    assert.deepEqual(missingAppleLogo(dir), names)
    if (hasLogo) copyFileSync(join(APPLE_LOGO_DIR, names[0]), join(dir, names[0]))
    assert.deepEqual(missingAppleLogo(dir), hasLogo ? names.slice(1) : names)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the fetch saves nothing from a download that isn't the expected file (#482)", () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-dmg-'))
  try {
    // A copy, so its output folder is this empty one.
    mkdirSync(join(dir, 'scripts'))
    for (const name of ['fetch-apple-sign-in-logo.mjs', 'apple-sign-in-logo.json']) copyFileSync(join(root, 'scripts', name), join(dir, 'scripts', name))
    const from = (bytes: Buffer) => {
      writeFileSync(join(dir, 'x.dmg'), bytes)
      const run = spawnSync(process.execPath, [join(dir, 'scripts/fetch-apple-sign-in-logo.mjs'), '--from', join(dir, 'x.dmg')], { encoding: 'utf8' })
      assert.equal(run.status, 1)
      assert.ok(!existsSync(join(dir, APPLE_LOGO.dir)))
      return run.stderr
    }
    assert.match(from(Buffer.from('<html>Not found</html>')), /Expected a disk image/)
    const image = Buffer.alloc(2048)
    image.write('koly', 1536)
    assert.match(from(image), /download has changed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a download that breaks off, or is stopped, leaves nothing behind (#482)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decanti-curl-'))
  try {
    mkdirSync(join(dir, 'scripts'))
    mkdirSync(join(dir, 'tmp'))
    for (const name of ['fetch-apple-sign-in-logo.mjs', 'apple-sign-in-logo.json']) copyFileSync(join(root, 'scripts', name), join(dir, 'scripts', name))
    // A curl that saves part of the file and then fails as a dropped connection does, or is interrupted like Ctrl-C.
    for (const end of ['exit 18', 'kill -INT $PPID; kill -INT $$']) {
      writeFileSync(join(dir, 'curl'), `#!/bin/sh\nwhile [ "$1" != --output ]; do shift; done\necho part > "$2"\n${end}\n`, { mode: 0o755 })
      const run = spawnSync(process.execPath, [join(dir, 'scripts/fetch-apple-sign-in-logo.mjs')], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: join(dir, 'tmp') } })
      assert.equal(run.status, 1, end)
      assert.match(run.stderr, /Could not download/, end)
      assert.deepEqual(readdirSync(join(dir, 'tmp')), [], end)
      assert.ok(!existsSync(join(dir, APPLE_LOGO.dir)), end)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every workflow and script that builds the app fetches the logo first (#482)', () => {
  const workflows = read('codemagic.yaml').toString().split(/^ {2}(?=[\w-]+:$)/m).filter((workflow) => /build:mobile|cap:sync|--mode mobile/.test(workflow))
  assert.equal(workflows.length, 4)
  for (const text of [...workflows, read('scripts/agent-testers/build-ios.sh').toString()]) {
    const at = text.indexOf(`${FETCH_APPLE_LOGO}\n`)
    assert.ok(at > 0 && at < text.search(/npm run (?:build:mobile|cap:sync)|vite build --mode mobile/), text.split('\n')[0])
  }
  // The website's runner never does.
  assert.doesNotMatch(read('.github/workflows/deploy.yml').toString(), /apple|mobile/)
})

test('the app is never built into dist/ without the logo (#482)', { skip: hasLogo && 'the logo is here' }, () => {
  const inside = join(root, 'dist', `logo-guard-${process.pid}`)
  const run = build(['--mode', 'mobile', '--outDir', inside])
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /Apple's sign-in logo is missing.*fetch-apple-sign-in-logo\.mjs/)
  assert.ok(!existsSync(inside))
})

test("the app ships Apple's files unmodified, and the website ships none of them (#482)", { skip }, () => {
  const out = mkdtempSync(join(tmpdir(), 'decanti-logo-build-'))
  try {
    const logos = Object.keys(APPLE_LOGO.files).map((name) => readFileSync(join(APPLE_LOGO_DIR, name), 'latin1'))
    for (const [mode, expected] of [['mobile', true], ['production', false]] as const) {
      const run = build(['--mode', mode, '--outDir', join(out, mode)])
      assert.equal(run.status, 0, run.stderr)
      const files = contents(join(out, mode))
      for (const logo of logos) assert.equal(files.includes(logo), expected, mode)
    }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})
