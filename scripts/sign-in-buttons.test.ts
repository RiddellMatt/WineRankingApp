import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { APPLE_LOGO, APPLE_LOGO_DIR, FETCH_APPLE_LOGO, missingAppleLogo } from './apple-sign-in-logo.ts'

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

test("nothing of Apple's is tracked in this public repo (#482)", () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split(/[\0\n]/).filter(Boolean)
  const names = Object.keys(APPLE_LOGO.files).map((name) => `${APPLE_LOGO.dir}/${name}`)
  assert.deepEqual(git('ls-files', '-z', APPLE_LOGO.dir), [])
  assert.deepEqual(git('check-ignore', ...names), names)
  const hashes = [APPLE_LOGO, ...Object.values(APPLE_LOGO.files)].map((file) => file.sha256)
  // With the files here, look inside every tracked file too: for the drawn path, and for a file pasted in as base64.
  const traces = hasLogo ? names.map(read).flatMap((logo) => [logo.toString().match(/ d="([^"]{60})/)![1], logo.toString('base64').slice(0, 400)]) : []
  for (const path of git('ls-files', '-z').filter((file) => existsSync(join(root, file)))) {
    const file = read(path)
    assert.ok(!hashes.includes(createHash('sha256').update(file).digest('hex')), path)
    for (const trace of traces) assert.ok(!file.includes(trace), path)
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
