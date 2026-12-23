import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

// Issue #515: the website's pages, opened in Chromium. Needs Playwright installed
// globally, as docs/RENDER_HARNESS.md does; without it these tests are skipped, which is
// what happens on the deploy's runner. Run them before a pull request that touches a page.

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PAGES = [
  '', '404.html', 'share.html', 'support.html', 'privacy.html', 'terms.html', 'delete-account.html',
  'wine-journal.html', 'restaurant-wine-list.html', 'cellar-tracker.html', 'reset-password.html', 'login-callback.html',
]
const LONG = 'W'.repeat(60)
const AGENTS = {
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  Android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
}
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}

// Playwright isn't in package.json, so only what is used here is typed.
interface Page {
  goto(url: string, options?: object): Promise<unknown>
  evaluate<T>(run: () => T): Promise<T>
  waitForTimeout(ms: number): Promise<void>
  waitForFunction(run: () => unknown): Promise<unknown>
  addInitScript(script: string): Promise<void>
  on(event: 'request', run: (request: { url(): string }) => void): void
  emulateMedia(options: { media: 'print' }): Promise<void>
  pdf(options?: object): Promise<Buffer>
  close(): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

/** Playwright's Chromium with this default text size, or null where it isn't installed. */
async function launch(textSize = 16): Promise<Browser | null> {
  const require = createRequire(import.meta.url)
  for (const find of [() => 'playwright', () => join(execSync('npm root -g').toString().trim(), 'playwright')]) {
    let chromium
    try {
      ;({ chromium } = require(find()))
    } catch {
      continue
    }
    if (!existsSync(chromium.executablePath())) return null
    return chromium.launch({ args: ['--no-proxy-server', `--blink-settings=defaultFontSize=${textSize}`] })
  }
  return null
}

/** A new page that can run this file's functions: tsx wraps the named ones in a helper the page doesn't have. */
async function open(chromium: Browser, options: object): Promise<Page> {
  const page = await chromium.newPage(options)
  await page.addInitScript('globalThis.__name = (value) => value')
  return page
}

let browser: Browser | null = null
let server: Server
let site = ''
/** What to do with a request for site.css or a font instead of answering it. */
let trouble: ((response: ServerResponse) => void) | null = null

before(async () => {
  browser = await launch()
  server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://site').pathname
    if (trouble && !path.endsWith('.html')) return trouble(response)
    const file = join(ROOT, path === '/' ? 'site/index.html' : `public${path}`)
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    response.end(readFileSync(file))
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

after(async () => {
  await browser?.close()
  server.closeAllConnections()
  server.close()
})

const SKIPPED = "Playwright isn't installed globally"

test('the hand-over pages are styled while their redirect runs', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  t.after(() => { trouble = null })
  const wrong: string[] = []
  for (const name of ['reset-password', 'login-callback']) {
    for (const [device, userAgent] of Object.entries(AGENTS)) {
      for (const [state, act] of [
        ['normal', null],
        ['files hang', () => {}],
        ['files are missing', (response: ServerResponse) => void response.writeHead(404).end()],
      ] as const) {
        const where = `${name} on ${device}, ${state}`
        const page = await open(browser, { userAgent, viewport: { width: 375, height: 667 } })
        const left: { url: string; after: number }[] = []
        const started = Date.now()
        page.on('request', (request) => {
          if (!request.url().startsWith('http')) left.push({ url: request.url(), after: Date.now() - started })
        })
        trouble = act
        // The redirect is not blocked: that is the point. It ends the load, so goto may reject.
        await page.goto(`${site}/${name}.html?code=abc`, { waitUntil: 'commit' }).catch(() => {})
        await page.waitForTimeout(400)
        const redirects = !(name === 'reset-password' && device === 'desktop')
        const target = `${device === 'Android' ? 'intent' : 'com.northline.decanti'}://${name}?code=abc`
        if (redirects ? !left[0]?.url.startsWith(target) : left.length > 0) wrong.push(`${where}: left for ${left[0]?.url}`)
        if (redirects && left[0]?.after > 2000) wrong.push(`${where}: the redirect took ${left[0].after}ms`)
        const seen = await page.evaluate(() => {
          const style = (selector: string) => getComputedStyle(document.querySelector(selector) as Element)
          const link = document.querySelector('#open') as HTMLElement
          const button = link.classList.contains('btn') && link.offsetParent !== null
          return {
            page: style('html').backgroundColor,
            text: style('body').color,
            font: style('body').fontFamily.split(',')[0],
            centred: style('main').textAlign,
            brand: style('.site-brand').textDecorationLine,
            logo: getComputedStyle(document.querySelector('.site-brand') as Element, '::before').width,
            link: button ? style('#open').backgroundColor : style('#open').color,
            height: button ? Math.min(44, link.getBoundingClientRect().height) : 44,
            // The home link is only as wide as the icon and the name, not the header row.
            narrowBrand: (document.querySelector('.site-brand') as Element).getBoundingClientRect().width < 160,
          }
        })
        const expected = {
          page: 'rgb(18, 8, 12)', text: 'rgb(247, 238, 241)', font: 'Inter', centred: 'center', brand: 'none', logo: '36px', height: 44, narrowBrand: true,
          link: name === 'login-callback' ? 'rgb(244, 213, 141)' : 'rgb(196, 30, 58)',
        }
        // On a desktop the reset button is hidden, but its colours still say the style applied.
        if (name === 'reset-password' && device === 'desktop') expected.link = 'rgb(255, 255, 255)'
        try {
          assert.deepEqual(seen, expected)
        } catch {
          wrong.push(`${where}: unstyled, ${JSON.stringify(seen)}`)
        }
        await page.close()
      }
    }
  }
  assert.deepEqual(wrong, [])
})

/** Everything that sticks out of the page sideways, and headings with a word broken in two. */
const measure = () => {
  for (const details of document.querySelectorAll('details')) details.open = true
  const width = window.innerWidth
  const out = [...document.body.querySelectorAll('*')].filter((element) => {
    const box = element.getBoundingClientRect()
    return box.width > 0 && (box.right > width + 0.5 || box.left < -0.5)
  })
  const broken: string[] = []
  for (const element of document.querySelectorAll('h1, h2, h3, .site-brand, .phone b, .phone small, .phone .score')) {
    const text = element.firstChild as Text
    for (const word of (text?.data ?? '').matchAll(/[\p{L}\d'.]+/gu)) {
      if (word[0].length >= 30) continue
      const range = document.createRange()
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) broken.push(word[0])
    }
  }
  return {
    scrolls: document.documentElement.scrollWidth - width,
    out: out.slice(0, 3).map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
    broken,
  }
}

for (const textSize of [16, 32]) {
  test(`no page scrolls sideways or breaks a heading's words at ${(100 * textSize) / 16}% text`, async (t) => {
    if (!browser) return t.skip(SKIPPED)
    const chromium = await launch(textSize)
    assert.ok(chromium)
    const wrong: string[] = []
    try {
      for (const width of [320, 375, 768, 1280]) {
        for (const path of [...PAGES, `share.html?wine=${LONG}`, `share.html?winery=${LONG}`, `share.html?score=${LONG}`]) {
          const page = await open(chromium, { viewport: { width, height: 760 } })
          // The hand-over pages never finish loading: their redirect stops them.
          const handoff = /reset-password|login-callback/.test(path)
          await page.goto(`${site}/${path}`, { waitUntil: handoff ? 'commit' : 'load' }).catch(() => {})
          await page.waitForFunction(() => document.querySelector('main'))
          await page.evaluate(() => document.fonts.ready.then(() => null))
          const seen = await page.evaluate(measure)
          if (seen.scrolls > 0 || seen.out.length > 0 || seen.broken.length > 0) wrong.push(`/${path.slice(0, 30)} at ${width}: ${JSON.stringify(seen)}`)
          await page.close()
        }
      }
    } finally {
      await chromium.close()
    }
    assert.deepEqual(wrong, [])
  })
}

test('the header starts at the same place on every page', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const width of [320, 375, 768, 1280]) {
    const edges = new Set<number>()
    for (const path of PAGES) {
      const page = await open(browser, { viewport: { width, height: 760 } })
      await page.goto(`${site}/${path}`, { waitUntil: 'commit' }).catch(() => {})
      await page.waitForFunction(() => document.querySelector('.site-brand'))
      edges.add(await page.evaluate(() => (document.querySelector('.site-brand') as Element).getBoundingClientRect().left))
      await page.close()
    }
    assert.equal(edges.size, 1, `${width}: ${[...edges].join(', ')}`)
  }
})

test('pages print as dark text on white, with the logo', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const path of PAGES) {
    const page = await open(browser, { viewport: { width: 1280, height: 760 } })
    await page.emulateMedia({ media: 'print' })
    // The hand-over pages never finish loading: their redirect stops them.
    await page.goto(`${site}/${path}`, { waitUntil: /reset-password|login-callback/.test(path) ? 'commit' : 'load' }).catch(() => {})
    await page.waitForFunction(() => document.querySelector('main'))
    const seen = await page.evaluate(() => {
      const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
      const pale: string[] = []
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const element = walk.currentNode.parentElement as HTMLElement
        if (!walk.currentNode.textContent?.trim() || !element.getClientRects().length) continue
        const [r, g, b] = (getComputedStyle(element).color.match(/[\d.]+/g) ?? []).map(Number)
        const contrast = 1.05 / (0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) + 0.05)
        if (contrast < 4.5) pale.push(`${element.tagName}: ${walk.currentNode.textContent.trim().slice(0, 20)}`)
      }
      const painted = [...document.querySelectorAll('html, body, body *')].filter((element) => {
        const style = getComputedStyle(element)
        return element.getClientRects().length && !element.closest('.notice[hidden]') && (style.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\)/.test(style.backgroundColor))
      })
      const logo = getComputedStyle(document.querySelector('.site-brand') as Element, '::before')
      return { pale, painted: painted.map((element) => element.className || element.tagName), logo: `${logo.width} ${logo.printColorAdjust}` }
    })
    assert.deepEqual(seen, { pale: [], painted: [], logo: '36px exact' }, `/${path}`)
    await page.close()
  }
})

test('regenerating the share card keeps its reds', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  const folder = mkdtempSync(join(tmpdir(), 'decanti-card-'))
  try {
    const card = join(folder, 'og-image.png')
    execFileSync(process.execPath, [join(ROOT, 'scripts/generate-og-image.mjs'), card])
    const { data, info } = await sharp(card).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [1200, 630])
    // The first wine's dot, #b3243f in site.css.
    const at = (181 * info.width + 847) * info.channels
    const dot = [...data.subarray(at, at + 3)]
    assert.ok([0xb3, 0x24, 0x3f].every((value, i) => Math.abs(value - dot[i]) <= 6), `the dot is rgb(${dot.join(', ')})`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
