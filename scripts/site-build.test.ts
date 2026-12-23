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
  'index', '404', 'share', 'top', 'support', 'privacy', 'terms', 'delete-account',
  'wine-journal', 'restaurant-wine-list', 'cellar-tracker', 'reset-password', 'login-callback',
].map((name) => `${name}.html`)
/** Styled inline: their redirect stops a linked stylesheet (scripts/site-pages.test.ts). */
const HANDOFF_PAGES = ['reset-password.html', 'login-callback.html']
const STORE_PAGES = ['index', 'share', 'top', 'wine-journal', 'restaurant-wine-list', 'cellar-tracker'].map((name) => `${name}.html`)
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
      const inline = [...html.matchAll(/url\('?([^')]+)'?\)/g)].map((m) => m[1])
      for (const url of [...links, ...sources, ...inline]) {
        assert.match(url, /^\.?\/[^/]/, `${page} loads ${url} from this site`)
        assert.ok(existsSync(join(dist, url)), `${page}: ${url} is in the build`)
      }
      assert.deepEqual(
        links.filter((url) => /icon|css$/.test(url)).map((url) => posix.join('/', url)),
        ['/favicon.ico', '/icons/favicon-96.png', '/icons/apple-touch-icon.png', ...(HANDOFF_PAGES.includes(page) ? [] : ['/site.css'])],
        page,
      )
    }
    const css = readFileSync(join(dist, 'site.css'), 'utf8')
    for (const [, url] of css.matchAll(/url\('([^']+)'\)/g)) assert.ok(existsSync(join(dist, url)), url)
  } finally {
    done()
  }
})

test('with both stores live, all six store pages carry both official badges and their credits', () => {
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
      // 16px has its own, bolder drawing: about 30%, where the app icon scaled down had 17%.
      assert.ok(glass / size ** 2 >= (size === 16 ? 0.25 : 0.15), `${size}px on ${background}: ${((100 * glass) / size ** 2).toFixed(1)}%`)
    }
  }
  // The 16px entry is the drawing in the repo, give or take another machine's rounding.
  const pixels = (image: Buffer | string) => sharp(image).ensureAlpha().raw().toBuffer()
  const drawn = await pixels(join(ROOT, 'resources/app-icons/favicon-16.svg'))
  const shipped = await pixels(images[0].png)
  assert.equal(shipped.length, drawn.length)
  assert.ok(shipped.every((value, i) => Math.abs(value - drawn[i]) <= 24), 'favicon-16.svg changed: run npm run icons:app')
  const touch = await sharp(join(ROOT, 'public/icons/apple-touch-icon.png')).metadata()
  assert.deepEqual([touch.width, touch.height, touch.hasAlpha], [180, 180, false])
  assert.equal((await sharp(join(ROOT, 'public/icons/favicon-96.png')).metadata()).width, 96)
})

const REMOVED = [
  'favicon.svg', 'favicon.png', 'guides.css', 'icon-source.svg', 'generate-icons.mjs',
  'brand/logo-navy.png', 'brand/logo-red.svg', 'brand/app-icon-navy-preview.jpg',
  'brand/theme-preview-navy.svg', 'brand/theme-preview-light.svg', 'brand/theme-preview-classic.svg', 'brand/theme-preview-red.jpg',
  'icons/pwa-192.png', 'icons/pwa-192-navy.png', 'icons/pwa-512.png', 'icons/pwa-512-navy.png',
]

/** The same names without an extension, or with one of the old variants after them. */
const REMOVED_PARTS = [
  /logo-navy/, /theme-preview-(navy|light|classic|red|\$)/, /app-icon-navy-preview/, /pwa-(192|512|\$)/, /icon-source/, /generate-icons/,
]

/**
 * The removed files that `source` names, whole or built from parts. A variable in a
 * path stands for any text, so `icons/${name}-${size}.png` counts: it can make
 * icons/pwa-192.png. If a new path is stopped here and can't, give it a name that says so.
 *
 * It can't catch a name with nothing to recognise in the source: a file name that is all
 * variable outside icons/ and brand/ (`${dir}/${file}`), a variable extension on its own
 * (`favicon${ext}`), one put together over several statements or with .concat(), join() or
 * replace(), or one that comes from the database, an email
 * template or a store listing (docs/OWNER_TODO.md covers the last two).
 */
function removedNames(source: string): string[] {
  const removed = REMOVED.map((path) => path.split('/').at(-1) as string)
  // Read 'a-' + 'b' as one string, and 'a-' + x + '.png' as a template. \0 is a variable.
  const joined = source
    .replace(/\$\{[^{}]*\}/g, '\0')
    .replace(/(['"`])\s*\+\s*(['"`])/g, '')
    .replace(/['"`]\s*\+\s*[\w.$?!()[\]]+\s*\+\s*['"`]/g, '\0')
    .replace(/((?:icons|brand)\/[\w-]*)['"`]\s*\+\s*\w+/g, '$1\0')
  const found = removed.filter((name) => joined.includes(name))
  for (const part of REMOVED_PARTS) found.push(...(source.match(part)?.slice(0, 1) ?? []))
  for (const [built] of joined.matchAll(/[\w./:-]*\0[\w./:\0-]*/g)) {
    const folder = built.split('/').at(-2) ?? ''
    const [stem, extension] = (built.split('/').at(-1) as string).split(/\.(?=[^.]*$)/)
    // With no word or no extension to go by, only the folder says it is one of these.
    const known = /(^|\0)(icons|brand)$/.test(folder)
    if (!stem || (!known && (extension === undefined || !/[a-z]{3}/i.test(stem)))) continue
    const part = (text: string) => text.replace(/\./g, '\\.').replace(/\0/g, '[\\w.-]*')
    // No extension: the variable may hold it.
    const pattern = new RegExp(`^${part(stem)}${extension === undefined ? '(\\.\\w+)?' : `\\.${part(extension)}`}$`)
    if (/\0/.test(stem + extension) && removed.some((name) => pattern.test(name))) found.push(built.replaceAll('\0', '${…}'))
  }
  return found
}

test('nothing names a brand file that was removed', () => {
  const self = 'scripts/site-build.test.ts'
  // Tracked, plus new files not yet added.
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter((path) => path && path !== self && existsSync(join(ROOT, path)))
  const found: string[] = []
  for (const path of files) {
    if (removedNames(path).length > 0) found.push(`${path} is back`)
    const data = readFileSync(join(ROOT, path))
    if (data.includes(0)) continue // Binary.
    const source = data.toString('utf8')
    for (const name of removedNames(source)) found.push(`${path}: ${name}`)
    // And the app's own paths, `${brandBase}/logo.png` or `icons/${name}.png`, lead to a file.
    if (!path.startsWith('src/')) continue
    for (const [, dir, file] of source.matchAll(/(brandBase\}\/|\bbrand\/|\bicons\/)([\w-]+(?:\$\{\w+\})?\.(?:png|jpg|svg|ico))/g)) {
      const folder = dir.startsWith('icons') ? 'public/icons' : 'public/brand'
      const pattern = new RegExp(`^${file.replace('.', '\\.').replace(/\$\{\w+\}/, '(-\\w+)?')}$`)
      assert.ok(readdirSync(join(ROOT, folder)).some((name) => pattern.test(name)), `${path} uses ${folder}/${file}, which exists`)
    }
  }
  assert.deepEqual(found, [])
})

test('a removed file built from parts is caught', () => {
  for (const source of [
    "`${brandBase}/logo${suffix}.png`",
    "'brand/logo-' + 'navy.png'",
    '`icons/${name}-${size}.png`',
    '`${import.meta.env.BASE_URL}icons/pwa-192${s}.png`',
    "base + 'icons/pwa-' + size + '.png'",
    '`brand/theme-preview-${theme}.svg`',
    'https://decantiwine.com/icons/pwa-512.png',
    "'icons/' + file",
    '`${brandBase}/app-icon-${theme}-preview.${type}`',
  ]) {
    assert.notDeepEqual(removedNames(source), [], source)
  }
  for (const source of ['`${brandBase}/logo-red.png`', '`icons/apple-touch-icon${suffix}.png`', '`shots/${name}-${size}.png`']) {
    assert.deepEqual(removedNames(source), [], source)
  }
})
