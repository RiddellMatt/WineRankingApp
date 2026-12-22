/**
 * The native launch screen next to the app's launch overlay (#481):
 *   node scripts/harness/launch.mjs [--out <folder>]
 * Draws each launch screen from the files that ship (../launch-layout.mjs), opens
 * the real mobile bundle as if in the native app, and compares the two pictures:
 * colour, the wordmark's visible width (2%) and centre (2 px). It also checks
 * that the overlay's wordmark is opaque from the moment the app hides the native
 * splash, even when the image loads slowly. Chromium, not a phone: it can't show
 * the native splash itself. Prints LAUNCH_CHECK lines; exit code 1 on a FAIL.
 */
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { androidLaunch, iosLaunch } from '../launch-layout.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const { chromium } = createRequire(import.meta.url)(join(execSync('npm root -g').toString().trim(), 'playwright'))
const out = parseArgs({ options: { out: { type: 'string' } } }).values.out ?? mkdtempSync(join(tmpdir(), 'launch-'))
mkdirSync(out, { recursive: true })

const SCALE = 2
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const CASES = [
  ...[[375, 667], [390, 844], [430, 932]].flatMap((size) => ['light', 'dark'].map((phone) => ({ platform: 'ios', size, phone }))),
  // 20:9 and 16:9
  ...[[360, 800], [360, 640]].flatMap((size) => ['light', 'dark'].map((phone) => ({ platform: 'android', size, phone }))),
  // A slow wordmark, the largest text size, and a theme that isn't the phone's.
  { platform: 'ios', size: [375, 667], phone: 'light', slow: true },
  { platform: 'ios', size: [430, 932], phone: 'dark', slow: true },
  { platform: 'ios', size: [375, 667], phone: 'dark', theme: 'light' },
  { platform: 'ios', size: [375, 667], phone: 'light', theme: 'classic' },
]

const data = (path) => `data:image/png;base64,${readFileSync(path).toString('base64')}`

function nativePage({ platform, phone }) {
  const page = (background, body) => `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${background}">${body}`
  if (platform === 'ios') {
    const { background, images, widthShare, maxWidth } = iosLaunch(phone)
    return page(background, `<img src="${data(images.at(-1))}" style="width:min(${widthShare * 100}vw, ${maxWidth}px)">`)
  }
  const { background, icon, square, circle } = androidLaunch(phone)
  return page(background, `<img src="${data(icon)}" style="width:${square}px;clip-path:circle(${circle / 2}px)">`)
}

/** The colour of the corner, and the box of everything that differs from it, in CSS px. */
async function look(png) {
  const { data: px, info: { width, height, channels } } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const box = [width, height, 0, 0]
  for (let i = 0; i < px.length; i += channels) {
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(px[i + c] - px[c]))) < 40) continue
    const x = (i / channels) % width
    const y = Math.floor(i / channels / width)
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x + 1); box[3] = Math.max(box[3], y + 1)
  }
  const [left, top, right, bottom] = box.map((v) => v / SCALE)
  return { background: `#${px.subarray(0, 3).toString('hex')}`, width: right - left, x: (left + right) / 2, y: (top + bottom) / 2 }
}

/** Runs before the app: a native bridge that notes when the splash is hidden and what the overlay shows from then on. */
function pretendNative({ platform, theme }) {
  if (platform === 'ios') window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }
  else window.androidBridge = { postMessage() {} }
  if (theme) localStorage.setItem('decanti.theme', theme)
  window.launch = { hidden: false, frames: 0, faults: [] }
  const watch = () => {
    const overlay = document.querySelector('.app-launch-overlay')
    if (!overlay || overlay.className.includes('--exit')) return
    const logo = overlay.querySelector('img')
    const opacity = Number(getComputedStyle(logo).opacity) * Number(getComputedStyle(overlay).opacity)
    window.launch.frames++
    if (opacity !== 1 || !logo.complete || !logo.naturalWidth) window.launch.faults.push({ opacity, loaded: logo.complete })
    requestAnimationFrame(watch)
  }
  window.Capacitor = {
    PluginHeaders: [{ name: 'SplashScreen', methods: [{ name: 'hide', rtype: 'promise' }] }],
    nativePromise: async () => {
      window.launch.hidden = true
      watch()
    },
  }
}

const dist = mkdtempSync(join(tmpdir(), 'launch-dist-'))
execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
  cwd: ROOT,
  env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_POSTHOG_KEY: '' },
  stdio: ['ignore', 'ignore', 'inherit'],
})

const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] })
let failed = false
try {
  for (const test of CASES) {
    const { platform, size: [width, height], phone, theme, slow } = test
    const name = [platform, `${width}x${height}`, phone, theme && `theme-${theme}`, slow && 'slow-image'].filter(Boolean).join('-')
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, isMobile: true, colorScheme: phone })
    const native = await context.newPage()
    await native.setContent(`<!doctype html><meta name="viewport" content="width=device-width">${nativePage(test)}`)
    const before = await native.screenshot({ path: join(out, `${name}-1-native.png`) })

    const app = await context.newPage()
    await app.route('**/*', async (route) => {
      const { pathname, host } = new URL(route.request().url())
      if (host !== 'localhost') return route.abort()
      const file = join(dist, pathname === '/' ? 'index.html' : pathname)
      if (slow && pathname.includes('/brand/wordmark')) await new Promise((done) => setTimeout(done, 700))
      try {
        await route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
      } catch {
        await route.fulfill({ status: 404 }).catch(() => {})
      }
    })
    await app.addInitScript(pretendNative, { platform, theme })
    await app.goto('http://localhost/')
    await app.waitForFunction(() => window.launch.hidden)
    const after = await app.screenshot({ path: join(out, `${name}-2-overlay.png`) })
    await app.waitForFunction(() => document.querySelector('.app-launch-overlay')?.className.includes('--exit'))
    const { frames, faults } = await app.evaluate(() => window.launch)

    const [a, b] = [await look(before), await look(after)]
    const wide = Math.abs(b.width / a.width - 1) * 100
    const off = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
    const wanted = (theme ?? (phone === 'light' ? 'light' : 'classic')) === 'light' ? '#ffffff' : '#12080c'
    const pass = a.background === (phone === 'light' ? '#ffffff' : '#12080c') && b.background === wanted &&
      wide <= 2 && off <= 2 && frames > 10 && faults.length === 0
    failed ||= !pass
    console.log(`LAUNCH_CHECK ${pass ? 'PASS' : 'FAIL'} ${name}: native ${a.background} ${a.width}px, overlay ${b.background} ${b.width}px, width differs ${wide.toFixed(1)}%, centre ${off}px; ${faults.length} of ${frames} frames after the splash without a solid wordmark`)
    await context.close()
  }
} finally {
  await browser.close()
  rmSync(dist, { recursive: true, force: true })
}
console.log(`Pictures: ${out}`)
process.exitCode = failed ? 1 : 0
