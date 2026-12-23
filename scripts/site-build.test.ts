import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

// Issue #515: what the website build ships, with the store switches off and on.

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PAGES = [
  'index', '404', 'share', 'support', 'privacy', 'terms', 'delete-account',
  'wine-journal', 'restaurant-wine-list', 'cellar-tracker', 'reset-password', 'login-callback',
].map((name) => `${name}.html`)
const STORE_PAGES = ['index', 'share', 'wine-journal', 'restaurant-wine-list', 'cellar-tracker'].map((name) => `${name}.html`)
const APPLE_URL = 'https://apps.apple.com/app/id6829230183'
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.northline.decanti'

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** Stand-ins with the official artwork's proportions; the real files are never in the repo. */
const STAND_INS = {
  'app-store.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40"/></svg>',
  'google-play.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="135" height="40"><rect width="135" height="40"/></svg>',
}

interface Setup {
  appStore: boolean
  playStore: boolean
  files?: Partial<Record<keyof typeof STAND_INS, string>>
  pinned?: boolean
}

/** Builds the website from a copy of the repo with its switches set, as launch day will. */
function buildSite({ appStore, playStore, files = {}, pinned = true }: Setup): { dist: string; ok: boolean; output: string; done: () => void } {
  const copy = mkdtempSync(join(tmpdir(), 'decanti-site-'))
  const edit = (path: string, change: (text: string) => string) => {
    const before = readFileSync(join(copy, path), 'utf8')
    const after = change(before)
    writeFileSync(join(copy, path), after)
    return after !== before
  }
  for (const path of ['site', 'public', 'src', 'scripts', 'index.html', 'vite.config.ts', 'package.json']) {
    cpSync(join(ROOT, path), join(copy, path), { recursive: true })
  }
  rmSync(join(copy, 'site/badges'), { recursive: true, force: true })
  symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'))
  edit('src/brand.ts', (text) => text
    .replace(/APP_STORE_LIVE: boolean = \w+/, `APP_STORE_LIVE: boolean = ${appStore}`)
    .replace(/PLAY_STORE_LIVE: boolean = \w+/, `PLAY_STORE_LIVE: boolean = ${playStore}`))
  for (const page of STORE_PAGES) {
    edit(page === 'index.html' ? 'site/index.html' : `public/${page}`, (text) => text
      .replace(/data-app-store="[^"]*"/, `data-app-store="${appStore ? APPLE_URL : ''}"`)
      .replace(/data-play-store="[^"]*"/, `data-play-store="${playStore ? PLAY_URL : ''}"`))
  }
  edit('scripts/store-badges.json', (text) => {
    const badges = JSON.parse(text) as Record<string, { file: keyof typeof STAND_INS; sha256: string | null }>
    for (const badge of Object.values(badges)) badge.sha256 = pinned ? sha256(STAND_INS[badge.file]) : null
    return JSON.stringify(badges)
  })
  mkdirSync(join(copy, 'site/badges'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(copy, 'site/badges', name), text)
  const run = spawnSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: copy, encoding: 'utf8' })
  return {
    dist: join(copy, 'dist'),
    ok: run.status === 0,
    output: run.stdout + run.stderr,
    done: () => rmSync(copy, { recursive: true, force: true }),
  }
}

const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')
const count = (html: string, find: RegExp) => [...html.matchAll(find)].length

test('with both stores off, the site ships no badge and every file its pages ask for', () => {
  const { dist, ok, output, done } = buildSite({ appStore: false, playStore: false, files: STAND_INS })
  try {
    assert.ok(ok, output)
    assert.ok(!existsSync(join(dist, 'badges')), 'no badge file, even with the artwork on this machine')
    assert.deepEqual(readdirSync(dist).filter((name) => name.endsWith('.html')).sort(), [...PAGES].sort())
    for (const page of PAGES) {
      const html = readFileSync(join(dist, page), 'utf8')
      assert.doesNotMatch(html, /\/badges\/|apple-itunes-app/, page)
      const links = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon|stylesheet|preload)"[^>]*href="([^"]+)"/g)].map((m) => m[1])
      const sources = [...html.matchAll(/\ssrc="([^"]+)"/g)].map((m) => m[1])
      for (const url of [...links, ...sources]) {
        assert.match(url, /^\.?\/[^/]/, `${page} loads ${url} from this site`)
        assert.ok(existsSync(join(dist, url)), `${page}: ${url} is in the build`)
      }
      assert.deepEqual(
        links.filter((url) => /icon|css$/.test(url)).map((url) => posix.join('/', url)),
        ['/favicon.ico', '/icons/favicon-96.png', '/icons/apple-touch-icon.png', '/site.css'],
        page,
      )
    }
    const css = readFileSync(join(dist, 'site.css'), 'utf8')
    for (const [, url] of css.matchAll(/url\('([^']+)'\)/g)) assert.ok(existsSync(join(dist, url)), url)
  } finally {
    done()
  }
})

test('with both stores live, all five store pages carry both official badges and their credits', () => {
  const { dist, ok, output, done } = buildSite({ appStore: true, playStore: true, files: STAND_INS })
  try {
    assert.ok(ok, output)
    for (const [name, source] of Object.entries(STAND_INS)) assert.equal(readFileSync(join(dist, 'badges', name), 'utf8'), source)
    for (const page of STORE_PAGES) {
      const html = readFileSync(join(dist, page), 'utf8')
      const apple = html.indexOf('<img src="/badges/app-store.svg" alt="Download on the App Store" />')
      const google = html.indexOf('<img src="/badges/google-play.svg" alt="Get it on Google Play" />')
      assert.ok(apple > 0 && google > apple, `${page}: both, Apple's first`)
      assert.equal(count(text(html), /Android is a trademark of Google LLC\./g), 1, page)
      assert.equal(count(text(html), /Apple, the Apple logo and iPhone are trademarks of Apple Inc\., registered in the U\.S\. and other countries\. App Store is a service mark of Apple Inc\. Google Play and the Google Play logo are trademarks of Google LLC\./g), 1, page)
      assert.match(html, /<meta name="apple-itunes-app" content="app-id=6829230183"/, page)
    }
  } finally {
    done()
  }
})

test('with one store live, only its badge ships', () => {
  const { dist, ok, output, done } = buildSite({ appStore: true, playStore: false, files: { 'app-store.svg': STAND_INS['app-store.svg'] } })
  try {
    assert.ok(ok, output)
    assert.deepEqual(readdirSync(join(dist, 'badges')), ['app-store.svg'])
    const html = readFileSync(join(dist, 'share.html'), 'utf8')
    assert.match(html, /hidden href="">Get it on Google Play<\/a>/)
    assert.doesNotMatch(html, /Google Play logo/)
  } finally {
    done()
  }
})

test('a live store without its exact official badge stops the build and names the file', () => {
  const cases: [Setup, RegExp][] = [
    [{ appStore: true, playStore: false }, /site\/badges\/app-store\.svg is missing/],
    [{ appStore: true, playStore: true, files: { 'app-store.svg': STAND_INS['app-store.svg'] } }, /site\/badges\/google-play\.svg is missing/],
    [{ appStore: false, playStore: true, files: { 'google-play.svg': '<svg/>' } }, /site\/badges\/google-play\.svg is not the pinned file/],
    [{ appStore: true, playStore: false, files: STAND_INS, pinned: false }, /site\/badges\/app-store\.svg has no sha256/],
  ]
  for (const [setup, message] of cases) {
    const { dist, ok, output, done } = buildSite(setup)
    try {
      assert.ok(!ok, `built anyway: ${message}`)
      assert.match(output, message)
      assert.ok(!existsSync(join(dist, 'index.html')), 'nothing was written')
    } finally {
      done()
    }
  }
})

test('no badge artwork is committed', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
  assert.deepEqual(tracked.filter((path) => path.startsWith('site/badges/')), [])
  assert.match(readFileSync(join(ROOT, '.gitignore'), 'utf8'), /^site\/badges\/$/m)
})

/** The PNGs inside an .ico. */
function icoImages(ico: Buffer): { size: number; png: Buffer }[] {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + 16 * i
    const at = ico.readUInt32LE(entry + 12)
    return { size: ico.readUInt8(entry), png: ico.subarray(at, at + ico.readUInt32LE(entry + 8)) }
  })
}

const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
const luminance = (r: number, g: number, b: number) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

test('the favicon shows the glass at 16 and 32px on light and dark tabs', async () => {
  const images = icoImages(readFileSync(join(ROOT, 'public/favicon.ico')))
  assert.deepEqual(images.map(({ size }) => size), [16, 32, 48])
  for (const { size, png } of images) {
    const meta = await sharp(png).metadata()
    assert.deepEqual([meta.width, meta.height], [size, size])
    for (const background of ['#ffffff', '#202124']) {
      const { data, info } = await sharp(png).flatten({ background }).raw().toBuffer({ resolveWithObject: true })
      const at = (x: number, y: number) => {
        const i = (y * size + x) * info.channels
        return luminance(data[i], data[i + 1], data[i + 2])
      }
      const tile = at(1, Math.floor(size / 2)) // Left edge: the icon's own off-white.
      let glass = 0
      // Inside the rounded corners, so the tab's colour never counts as the glass.
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const corner = Math.min(x, size - 1 - x) < size / 4 && Math.min(y, size - 1 - y) < size / 4
          if (!corner && contrast(at(x, y), tile) >= 3) glass++
        }
      }
      assert.ok(glass / size ** 2 >= 0.15, `${size}px on ${background}: ${((100 * glass) / size ** 2).toFixed(1)}%`)
    }
  }
  const touch = await sharp(join(ROOT, 'public/icons/apple-touch-icon.png')).metadata()
  assert.deepEqual([touch.width, touch.height, touch.hasAlpha], [180, 180, false])
  assert.equal((await sharp(join(ROOT, 'public/icons/favicon-96.png')).metadata()).width, 96)
})

test('nothing names a brand file that was removed', () => {
  const removed = [
    /favicon\.(svg|png)/, /logo-navy/, /logo-red\.svg/, /theme-preview-(navy|light|classic|red|\$)/, /app-icon-navy-preview/,
    /pwa-(192|512|\$)/, /icon-source/, /generate-icons/, /guides\.css/,
  ]
  const self = 'scripts/site-build.test.ts'
  // Tracked, plus new files not yet added.
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter((path) => path && path !== self && existsSync(join(ROOT, path)))
  const found: string[] = []
  for (const path of files) {
    for (const name of removed) if (name.test(path)) found.push(`${path} is back`)
    const data = readFileSync(join(ROOT, path))
    if (data.includes(0)) continue // Binary.
    const source = data.toString('utf8')
    for (const name of removed) if (name.test(source)) found.push(`${path}: ${source.match(name)?.[0]}`)
    // Paths built from parts: `${brandBase}/logo.png`, `${BASE_URL}icons/${name}.png`.
    if (!path.startsWith('src/')) continue
    for (const [, dir, file] of source.matchAll(/(brandBase\}\/|\bbrand\/|\bicons\/)([\w-]+(?:\$\{\w+\})?\.(?:png|jpg|svg|ico))/g)) {
      const folder = dir.startsWith('icons') ? 'public/icons' : 'public/brand'
      const pattern = new RegExp(`^${file.replace('.', '\\.').replace(/\$\{\w+\}/, '(-\\w+)?')}$`)
      assert.ok(readdirSync(join(ROOT, folder)).some((name) => pattern.test(name)), `${path} uses ${folder}/${file}, which exists`)
    }
  }
  assert.deepEqual(found, [])
})
